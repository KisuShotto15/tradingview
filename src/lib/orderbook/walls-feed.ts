/**
 * The live feed behind the order-walls indicator: Binance spot's order book
 * for one symbol, kept locally from the REST snapshot plus the diff stream,
 * and optionally Coinbase's spot book for the same coin (`BTC-USD`) summed
 * into it, as aggregated heatmaps do (a stablecoin counts as the currency it
 * is pegged to). Both straight from the browser (no Vercel Function in
 * between), sampled once a second through the anti-spoof filter and recorded
 * every `COLUMN_MS` into IndexedDB, so the history survives a reload.
 *
 * Binance is the backbone: its book decides whether the feed is live, and
 * Coinbase is added whenever its own book is in sync. Coinbase sends every
 * level it has, from a cent to millions, so only prices within `NEAR_PCT` of
 * the mid are taken from it.
 *
 * Where a server records too (workers/walls-recorder, one snapshot a minute
 * into Supabase), its rows fill the hours this device was not recording; the
 * device's own 10s columns win wherever both exist (`mergeHistory`).
 *
 * Without that server, the history only exists for the time the app had the indicator on: nothing
 * records while it is closed.
 */
import { LocalBook, type DepthDiff, type DepthSnapshot } from "./book";
import { createClient } from "@/lib/supabase/client";
import { CoinbaseBook, coinbaseProductFor } from "./coinbase-book";
import { appendServerRows, mergeHistory, serverColumns, type ServerRow } from "./server-history";
import {
  StableTracker,
  bucketize,
  bucketizeNear,
  mergeBuckets,
  pruneColumns,
  toColumn,
  type Buckets,
  type WallColumn,
} from "./walls";

const REST = "https://api.binance.com/api/v3/depth";
const WS = "wss://stream.binance.com:9443/ws";
/** Coinbase's public feed; `level2_batch` needs no key. */
const CB_WS = "wss://ws-feed.exchange.coinbase.com";
/** How far from the mid a Coinbase level is still taken. */
const NEAR_PCT = 0.3;

/** Base bucket in quote currency. BTC only for now: $10. */
export const BASE_STEP = 10;
/** A column is recorded this often. */
export const COLUMN_MS = 10_000;
/** History kept, locally. */
export const KEEP_MS = 24 * 3600_000;
/** Buckets under this are not recorded (the threshold can go no lower). */
export const STORE_FLOOR = 10;
const SAMPLE_MS = 1000;
const STALE_MS = 20_000;
const RESYNC_MIN_GAP_MS = 5000;
/**
 * How often a running feed asks the server for the minutes it recorded since
 * the last ask. The server rows used to be loaded once, when the feed started:
 * a tab left open in the background (or a phone asleep) stops recording on
 * its own, and the hours it missed stayed empty until a reload, although the
 * server had every minute of them. It also asks on wake.
 */
const SERVER_REFRESH_MS = 5 * 60_000;
/** The least time between two server asks, however many wake events arrive. */
const SERVER_REFRESH_MIN_GAP_MS = 20_000;
/** The longest the history waits for the first server answer before drawing without it. */
const SERVER_WAIT_MS = 8_000;

export type WallsStatus = "connecting" | "live" | "down";

export interface WallsState {
  status: WallsStatus;
  /** Resting quantity per base bucket now, after the anti-spoof filter. */
  bids: Buckets;
  asks: Buckets;
  mid: number | null;
  history: WallColumn[];
  /** Exchanges summed into the current book, e.g. ["Binance", "Coinbase"]. */
  sources: string[];
  /** Bumped on every change, for cheap redraw checks. */
  version: number;
}

type Listener = (s: WallsState) => void;

class WallsFeed {
  private book = new LocalBook();
  private bidTracker: StableTracker;
  private askTracker: StableTracker;
  private ws: WebSocket | null = null;
  private buffer: DepthDiff[] = [];
  private listeners = new Set<Listener>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private lastMsgAt = 0;
  private lastResyncAt = 0;
  private syncing = false;
  private backoff = 1000;
  private running = false;
  private lastColumnAt = 0;
  private state: WallsState;
  private cb = new CoinbaseBook();
  private cbWs: WebSocket | null = null;
  private cbOn = false;
  private cbLastMsgAt = 0;
  private cbBackoff = 1000;
  private cbTimer: ReturnType<typeof setTimeout> | null = null;
  /** This device's own columns (IndexedDB + live), 10s apart. */
  private local: WallColumn[] = [];
  /** Rows the server recorded, and the columns made of them for the current exchanges. */
  private serverRows: ServerRow[] = [];
  private serverCols: WallColumn[] = [];
  private serverLoading = false;
  /**
   * False until the first server load has answered (or failed, or timed out).
   * Until then the history is held back: drawn from this device's columns
   * alone it hatches every hour the app was closed and bridges walls across
   * them, and a few seconds later the server rows fill the hatch and cut those
   * walls, which read as the chart changing its mind.
   */
  private serverReady = false;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastServerAskAt = 0;
  private onWake = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    this.refreshServer();
  };

  readonly symbol: string;

  constructor(symbol: string, minAgeMs: number) {
    this.symbol = symbol;
    this.bidTracker = new StableTracker(minAgeMs);
    this.askTracker = new StableTracker(minAgeMs);
    this.state = { status: "connecting", bids: new Map(), asks: new Map(), mid: null, history: [], sources: ["Binance"], version: 0 };
  }

  /** Sum Coinbase's book into Binance's (where the coin is listed there). */
  setCoinbase(on: boolean): void {
    const want = on && coinbaseProductFor(this.symbol) !== null;
    if (want === this.cbOn) return;
    this.cbOn = want;
    this.rebuildServer();
    if (want && this.running) this.connectCb();
    if (!want) this.closeCb();
  }

  setMinAge(ms: number): void {
    this.bidTracker.setWindow(ms);
    this.askTracker.setWindow(ms);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (!this.running) this.start();
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
      // A remount (a layout switch, a timeframe change) should not tear the
      // book down and lose a minute of anti-spoof history.
      if (this.listeners.size === 0 && !this.stopTimer) {
        this.stopTimer = setTimeout(() => {
          this.stopTimer = null;
          if (this.listeners.size === 0) this.stop();
        }, 10_000);
      }
    };
  }

  get current(): WallsState {
    return this.state;
  }

  private emit(patch: Partial<WallsState>): void {
    this.state = { ...this.state, ...patch, version: this.state.version + 1 };
    for (const fn of this.listeners) fn(this.state);
  }

  private start(): void {
    this.running = true;
    void loadHistory(this.symbol).then((cols) => {
      if (!this.running) return;
      // Keyed by time: a feed restarted within the session already holds some
      // of these columns in memory.
      const byT = new Map<number, WallColumn>();
      for (const c of [...cols, ...this.local]) byT.set(c.t, c);
      this.local = pruneColumns([...byT.values()].sort((a, b) => a.t - b.t), Date.now(), KEEP_MS);
      this.emit({ history: this.history() });
    });
    this.refreshServer(true);
    if (!this.serverReady) this.readyTimer = setTimeout(() => this.markServerReady(), SERVER_WAIT_MS);
    this.timers.push(setInterval(() => this.refreshServer(), SERVER_REFRESH_MS));
    if (typeof window !== "undefined") {
      document.addEventListener("visibilitychange", this.onWake);
      window.addEventListener("focus", this.onWake);
      window.addEventListener("online", this.onWake);
    }
    this.connect();
    this.timers.push(setInterval(() => this.sample(), SAMPLE_MS));
    if (this.cbOn) this.connectCb();
    this.timers.push(
      setInterval(() => {
        if (this.ws && Date.now() - this.lastMsgAt > STALE_MS) this.ws.close();
        if (this.cbWs && Date.now() - this.cbLastMsgAt > STALE_MS) this.cbWs.close();
      }, 5000),
    );
  }

  /**
   * Fetch the server rows newer than the newest one held (the whole kept
   * window the first time) and add them to the history.
   */
  private refreshServer(force = false): void {
    const now = Date.now();
    if (this.serverLoading) return;
    if (!force && now - this.lastServerAskAt < SERVER_REFRESH_MIN_GAP_MS) return;
    this.serverLoading = true;
    this.lastServerAskAt = now;
    const cutoff = now - KEEP_MS;
    const newest = this.serverRows.at(-1)?.t;
    const since = newest !== undefined ? Math.max(cutoff, newest + 1) : cutoff;
    void loadServerRows(this.symbol, since)
      .then((rows) => {
        if (!this.running) return;
        const next = appendServerRows(this.serverRows, rows, Date.now() - KEEP_MS);
        if (rows.length === 0 && next.length === this.serverRows.length) return;
        this.serverRows = next;
        this.rebuildServer();
      })
      .finally(() => {
        this.serverLoading = false;
        this.markServerReady();
      });
  }

  private markServerReady(): void {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    if (this.serverReady) return;
    this.serverReady = true;
    if (this.running) this.emit({ history: this.history() });
  }

  /** Local columns over the server's, within the kept window. */
  private history(): WallColumn[] {
    if (!this.serverReady) return [];
    return pruneColumns(mergeHistory(this.local, this.serverCols), Date.now(), KEEP_MS);
  }

  private rebuildServer(): void {
    const ex = new Set(this.cbOn ? ["binance", "coinbase"] : ["binance"]);
    this.serverCols = this.serverRows.length ? serverColumns(this.serverRows, ex) : [];
    if (this.running) this.emit({ history: this.history() });
  }

  private connectCb(): void {
    const product = coinbaseProductFor(this.symbol);
    if (!this.running || !this.cbOn || !product || this.cbWs) return;
    const ws = new WebSocket(CB_WS);
    this.cbWs = ws;
    this.cbLastMsgAt = Date.now();
    ws.onopen = () => {
      this.cbBackoff = 1000;
      ws.send(JSON.stringify({ type: "subscribe", product_ids: [product], channels: ["level2_batch"] }));
    };
    ws.onmessage = (ev) => {
      this.cbLastMsgAt = Date.now();
      try {
        this.cb.handle(JSON.parse(typeof ev.data === "string" ? ev.data : ""));
      } catch {
        /* not JSON: ignored */
      }
    };
    ws.onclose = () => {
      if (this.cbWs !== ws) return;
      this.cbWs = null;
      this.cb.reset();
      if (!this.running || !this.cbOn) return;
      this.cbTimer = setTimeout(() => {
        this.cbTimer = null;
        this.connectCb();
      }, this.cbBackoff);
      this.cbBackoff = Math.min(this.cbBackoff * 2, 60_000);
    };
    ws.onerror = () => ws.close();
  }

  private closeCb(): void {
    if (this.cbTimer) clearTimeout(this.cbTimer);
    this.cbTimer = null;
    const ws = this.cbWs;
    this.cbWs = null;
    ws?.close();
    this.cb.reset();
  }

  private stop(): void {
    this.running = false;
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    if (typeof window !== "undefined") {
      document.removeEventListener("visibilitychange", this.onWake);
      window.removeEventListener("focus", this.onWake);
      window.removeEventListener("online", this.onWake);
    }
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.book.reset();
    this.buffer = [];
    this.closeCb();
  }

  private connect(): void {
    if (!this.running) return;
    this.emit({ status: "connecting" });
    const ws = new WebSocket(`${WS}/${this.symbol.toLowerCase()}@depth@1000ms`);
    this.ws = ws;
    this.lastMsgAt = Date.now();
    ws.onopen = () => {
      this.backoff = 1000;
      void this.resync();
    };
    ws.onmessage = (ev) => {
      this.lastMsgAt = Date.now();
      let d: DepthDiff;
      try {
        d = JSON.parse(typeof ev.data === "string" ? ev.data : "");
      } catch {
        return;
      }
      if (typeof d?.U !== "number" || typeof d?.u !== "number") return;
      if (!this.book.ready || this.syncing) {
        this.buffer.push(d);
        if (this.buffer.length > 500) this.buffer.shift();
        return;
      }
      if (this.book.apply(d) === "gap") void this.resync();
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.book.reset();
      this.buffer = [];
      if (!this.running) return;
      this.emit({ status: "down" });
      this.reconnectTimer = setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 30_000);
    };
    ws.onerror = () => ws.close();
  }

  /** Fetch a snapshot and replay the buffered events over it. */
  private async resync(): Promise<void> {
    if (this.syncing) return;
    const wait = this.lastResyncAt + RESYNC_MIN_GAP_MS - Date.now();
    this.syncing = true;
    this.book.reset();
    try {
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastResyncAt = Date.now();
      const res = await fetch(`${REST}?symbol=${this.symbol}&limit=5000`);
      if (!res.ok) throw new Error(`depth ${res.status}`);
      const snap = (await res.json()) as DepthSnapshot;
      if (!this.running) return;
      this.book.loadSnapshot(snap);
      const pending = this.buffer;
      this.buffer = [];
      for (const d of pending) {
        if (this.book.apply(d) === "gap") {
          // The snapshot is older than the stream we hold: try again.
          this.syncing = false;
          void this.resync();
          return;
        }
      }
      this.emit({ status: "live" });
    } catch {
      this.book.reset();
      if (this.running) this.emit({ status: "down" });
      // Retried through a reconnect.
      this.ws?.close();
    } finally {
      this.syncing = false;
    }
  }

  private sample(): void {
    const now = Date.now();
    if (!this.book.ready || this.syncing) return;
    const bb = this.book.bestBid();
    const ba = this.book.bestAsk();
    const mid = bb !== null && ba !== null ? (bb + ba) / 2 : null;
    let rawBids = bucketize(this.book.bids, BASE_STEP);
    let rawAsks = bucketize(this.book.asks, BASE_STEP);
    const sources = ["Binance"];
    if (this.cbOn && this.cb.ready && mid !== null) {
      const lo = mid * (1 - NEAR_PCT);
      const hi = mid * (1 + NEAR_PCT);
      rawBids = mergeBuckets(rawBids, bucketizeNear(this.cb.bids, BASE_STEP, lo, hi));
      rawAsks = mergeBuckets(rawAsks, bucketizeNear(this.cb.asks, BASE_STEP, lo, hi));
      sources.push("Coinbase");
    }
    this.bidTracker.sample(now, rawBids);
    this.askTracker.sample(now, rawAsks);
    const bids = this.bidTracker.stable(now);
    const asks = this.askTracker.stable(now);
    let history = this.state.history;
    if (now - this.lastColumnAt >= COLUMN_MS) {
      this.lastColumnAt = now;
      const col = toColumn(now, bids, asks, STORE_FLOOR);
      this.local = pruneColumns([...this.local, col], now, KEEP_MS);
      history = this.history();
      void saveColumn(this.symbol, col, now - KEEP_MS);
    }
    this.emit({ bids, asks, mid, history, sources, status: "live" });
  }
}

const feeds = new Map<string, WallsFeed>();

/** The shared feed for a symbol's spot book. */
export function wallsFeed(symbol: string, minAgeMs: number, coinbase = false): WallsFeed {
  let f = feeds.get(symbol);
  if (!f) {
    f = new WallsFeed(symbol, minAgeMs);
    feeds.set(symbol, f);
  } else {
    f.setMinAge(minAgeMs);
  }
  f.setCoinbase(coinbase);
  return f;
}

// --- Server history ----------------------------------------------------------

/**
 * Rows the walls recorder stored since `sinceMs`, oldest first. Paged, since
 * PostgREST answers at most 1000 rows a request (a day is ~2900). Nothing at
 * all when the table does not exist or the user is signed out: the heatmap
 * then shows only what this device recorded, as it did before.
 */
async function loadServerRows(symbol: string, sinceMs: number): Promise<ServerRow[]> {
  try {
    const sb = createClient();
    const out: ServerRow[] = [];
    const PAGE = 1000;
    for (let from = 0; from < 20 * PAGE; from += PAGE) {
      const { data, error } = await sb
        .from("order_wall_snapshots")
        .select("t,exchange,bids,asks")
        .eq("symbol", symbol)
        .gte("t", sinceMs)
        .order("t", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error || !Array.isArray(data)) break;
      for (const r of data as Array<Record<string, unknown>>) {
        if (Array.isArray(r.bids) && Array.isArray(r.asks))
          out.push({ t: Number(r.t), exchange: String(r.exchange), bids: r.bids as number[], asks: r.asks as number[] });
      }
      if (data.length < PAGE) break;
    }
    return out;
  } catch {
    return [];
  }
}

// --- IndexedDB -------------------------------------------------------------

const DB = "kisu-order-walls";
const STORE = "columns";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: ["s", "t"] });
        store.createIndex("t", "t");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const db = () => (dbPromise ??= openDb());

async function loadHistory(symbol: string): Promise<WallColumn[]> {
  const d = await db();
  if (!d) return [];
  return new Promise((resolve) => {
    try {
      const range = IDBKeyRange.bound([symbol, Date.now() - KEEP_MS], [symbol, Infinity]);
      const req = d.transaction(STORE).objectStore(STORE).getAll(range);
      req.onsuccess = () =>
        resolve((req.result as Array<WallColumn & { s: string }>).map(({ t, bids, asks }) => ({ t, bids, asks })));
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function saveColumn(symbol: string, col: WallColumn, cutoff: number): Promise<void> {
  const d = await db();
  if (!d) return;
  try {
    const tx = d.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.put({ s: symbol, ...col });
    store.delete(IDBKeyRange.bound([symbol, 0], [symbol, cutoff]));
  } catch {
    /* storage full or unavailable: the history stays in memory */
  }
}

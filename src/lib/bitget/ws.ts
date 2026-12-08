import type { Candle, Timeframe } from "@/lib/binance/types";
import { bitgetGranularity, bitgetSymbol } from "./public";
import { FeedStatusEmitter, STALE_MS, WATCHDOG_MS } from "@/lib/feed-status";
import type { KlineSubscription, MiniTick, Trade } from "@/lib/bybit/ws";

/**
 * Bitget public USDT-M socket, with the same `subscribeKline` /
 * `subscribeMiniTickers` / `subscribeTrades` shape as the Bybit and Binance
 * clients, so the chart and the watchlists pick a socket by source kind and
 * otherwise treat them alike. Same reconnect, watchdog and status as Bybit's.
 *
 * Protocol: `{op: "subscribe", args: [{instType, channel, instId}]}`, a plain
 * "ping" text frame at least every 30s (answered "pong"; the server drops a
 * connection silent for two minutes), and pushes keyed by `arg`.
 */

const WS_URL = "wss://ws.bitget.com/v2/ws/public";
const INST_TYPE = "USDT-FUTURES";
const PING_MS = 25_000;

interface Arg {
  instType: string;
  channel: string;
  instId: string;
}

interface Push {
  action?: "snapshot" | "update";
  arg?: Arg;
  data?: unknown[];
}

const keyOf = (a: Arg) => `${a.channel}:${a.instId}`;
const argOf = (channel: string, symbol: string): Arg => ({
  instType: INST_TYPE,
  channel,
  instId: bitgetSymbol(symbol),
});

/** A kline row as pushed: [start ms, open, high, low, close, baseVol, …]. */
export function parseBitgetKlineRow(r: string[]): Candle {
  return {
    time: Math.floor(parseInt(r[0], 10) / 1000),
    open: parseFloat(r[1]),
    high: parseFloat(r[2]),
    low: parseFloat(r[3]),
    close: parseFloat(r[4]),
    volume: parseFloat(r[5]),
  };
}

/**
 * Trades as pushed, oldest first. Bitget batches executions newest first
 * (descending trade ids), and the chart takes the last one it is handed as
 * the current price.
 */
export function parseBitgetTrades(rows: { ts: string; price: string; size: string }[]): Trade[] {
  return rows
    .map((t) => ({ price: parseFloat(t.price), qty: parseFloat(t.size), ms: parseInt(t.ts, 10) }))
    .sort((a, b) => a.ms - b.ms)
    .map(({ price, qty, ms }) => ({ price, qty, time: Math.floor(ms / 1000) }));
}

class BitgetWS {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private subs = new Map<string, { arg: Arg; sub: KlineSubscription }>();
  // Several components can watch one symbol (a watchlist row and the order
  // panel's quote), so a ticker key fans out to a set, as on Bybit.
  private tickerSubs = new Map<string, { arg: Arg; listeners: Set<{ onTick: (t: MiniTick) => void; ticker: string }> }>();
  private tickerLast = new Map<string, { price: number; pct: number }>();
  private tradeSubs = new Map<string, { arg: Arg; onTrade: (t: Trade) => void }>();
  private connected = false;
  private closing = false;
  private lastMsgAt = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  readonly status = new FeedStatusEmitter();

  private subCount(): number {
    return this.subs.size + this.tickerSubs.size + this.tradeSubs.size;
  }

  private allArgs(): Arg[] {
    return [
      ...[...this.subs.values()].map((s) => s.arg),
      ...[...this.tickerSubs.values()].map((s) => s.arg),
      ...[...this.tradeSubs.values()].map((s) => s.arg),
    ];
  }

  /** See BybitWS.startWatchdog: the pongs prove the socket is alive. */
  private startWatchdog() {
    if (this.watchdog) return;
    this.watchdog = setInterval(() => {
      if (this.closing || !this.connected || this.subCount() === 0) return;
      if (Date.now() - this.lastMsgAt < STALE_MS.bitget) return;
      this.status.set("connecting");
      try {
        this.ws?.close();
      } catch {
        // Already gone.
      }
    }, WATCHDOG_MS);
  }

  private stopWatchdog() {
    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }
  }

  connect() {
    if (this.ws || this.closing) return;
    this.status.set("connecting");
    this.ws = new WebSocket(WS_URL);

    this.ws.onopen = () => {
      this.connected = true;
      this.reconnectAttempts = 0;
      this.lastMsgAt = Date.now();
      this.status.set("live");
      this.startWatchdog();
      const args = this.allArgs();
      if (args.length > 0) this.send({ op: "subscribe", args });
      this.pingTimer = setInterval(() => {
        if (this.ws && this.connected) this.ws.send("ping");
      }, PING_MS);
    };

    this.ws.onmessage = (ev) => {
      this.lastMsgAt = Date.now();
      if (typeof ev.data !== "string" || ev.data === "pong") return;
      try {
        const msg = JSON.parse(ev.data) as Push;
        if (!msg.arg || !Array.isArray(msg.data)) return;
        const ch = msg.arg.channel;
        if (ch.startsWith("candle")) this.dispatchKline(msg);
        else if (ch === "ticker") this.dispatchTicker(msg);
        else if (ch === "trade") this.dispatchTrade(msg);
      } catch {
        // ignore
      }
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.ws = null;
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.stopWatchdog();
      this.status.set(this.closing ? "down" : "connecting");
      if (!this.closing) this.scheduleReconnect();
    };

    this.ws.onerror = () => this.ws?.close();
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    const delay = Math.min(30000, 1000 * 2 ** this.reconnectAttempts);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private send(payload: object) {
    if (this.ws && this.connected) this.ws.send(JSON.stringify(payload));
  }

  private dispatchKline(msg: Push) {
    const entry = this.subs.get(keyOf(msg.arg!));
    if (!entry) return;
    const rows = (msg.data as string[][]).map(parseBitgetKlineRow).sort((a, b) => a.time - b.time);
    // The subscribe snapshot carries the recent history, which the chart
    // already holds from REST: only its live bar is news.
    const fresh = msg.action === "snapshot" ? rows.slice(-1) : rows;
    for (const c of fresh) entry.sub.onCandle(c);
  }

  private dispatchTicker(msg: Push) {
    const entry = this.tickerSubs.get(keyOf(msg.arg!));
    const d = msg.data?.[0] as { lastPr?: string; change24h?: string } | undefined;
    if (!entry || !d) return;
    const key = keyOf(msg.arg!);
    let last = this.tickerLast.get(key);
    if (!last) {
      last = { price: 0, pct: 0 };
      this.tickerLast.set(key, last);
    }
    if (d.lastPr !== undefined) last.price = parseFloat(d.lastPr);
    if (d.change24h !== undefined) last.pct = parseFloat(d.change24h) * 100;
    if (!(last.price > 0)) return;
    for (const { onTick, ticker } of entry.listeners) {
      onTick({ symbol: ticker, close: last.price, open: 0, pct: last.pct });
    }
  }

  private dispatchTrade(msg: Push) {
    // The subscribe snapshot is the last trades before we joined: old prices
    // that would drag the live bar back.
    if (msg.action === "snapshot") return;
    const entry = this.tradeSubs.get(keyOf(msg.arg!));
    if (!entry) return;
    for (const t of parseBitgetTrades(msg.data as { ts: string; price: string; size: string }[])) entry.onTrade(t);
  }

  private ensure(args: Arg[]) {
    if (this.connected) {
      if (args.length > 0) this.send({ op: "subscribe", args });
    } else if (!this.ws) this.connect();
  }

  private drop(args: Arg[]) {
    if (this.connected && args.length > 0) this.send({ op: "unsubscribe", args });
  }

  subscribeKline(sub: KlineSubscription): () => void {
    const arg = argOf(`candle${bitgetGranularity(sub.interval as Timeframe)}`, sub.symbol);
    const key = keyOf(arg);
    const entry = { arg, sub };
    this.subs.set(key, entry);
    this.ensure([arg]);
    return () => {
      if (this.subs.get(key) !== entry) return;
      this.subs.delete(key);
      this.drop([arg]);
    };
  }

  subscribeTrades(symbol: string, onTrade: (t: Trade) => void): () => void {
    const arg = argOf("trade", symbol);
    const key = keyOf(arg);
    const entry = { arg, onTrade };
    this.tradeSubs.set(key, entry);
    this.ensure([arg]);
    return () => {
      if (this.tradeSubs.get(key) !== entry) return;
      this.tradeSubs.delete(key);
      this.drop([arg]);
    };
  }

  /** Live 24h tickers; each tick echoes the caller's exact symbol. */
  subscribeMiniTickers(symbols: string[], onTick: (t: MiniTick) => void): () => void {
    const added: Arg[] = [];
    const mine = symbols.map((s) => {
      const arg = argOf("ticker", s);
      const key = keyOf(arg);
      let entry = this.tickerSubs.get(key);
      if (!entry) {
        entry = { arg, listeners: new Set() };
        this.tickerSubs.set(key, entry);
        added.push(arg);
      }
      const listener = { onTick, ticker: s };
      entry.listeners.add(listener);
      const last = this.tickerLast.get(key);
      if (last && last.price > 0) onTick({ symbol: s, close: last.price, open: 0, pct: last.pct });
      return { key, listener };
    });
    this.ensure(added);
    return () => {
      const gone: Arg[] = [];
      for (const { key, listener } of mine) {
        const entry = this.tickerSubs.get(key);
        if (!entry) continue;
        entry.listeners.delete(listener);
        if (entry.listeners.size === 0) {
          this.tickerSubs.delete(key);
          this.tickerLast.delete(key);
          gone.push(entry.arg);
        }
      }
      this.drop(gone);
    };
  }

  close() {
    this.closing = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.stopWatchdog();
    this.status.set("down");
    this.ws?.close();
    this.ws = null;
  }
}

let singleton: BitgetWS | null = null;
export function getBitgetWS(): BitgetWS {
  if (typeof window === "undefined") return new BitgetWS();
  if (!singleton) singleton = new BitgetWS();
  return singleton;
}

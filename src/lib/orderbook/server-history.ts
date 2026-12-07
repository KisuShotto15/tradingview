/**
 * Order-wall history recorded by a server (workers/walls-recorder), so the
 * heatmap has a past even for the hours this device had the app closed.
 *
 * The recorder takes one snapshot a minute per exchange, buckets it the same
 * way the browser does and stores the buckets of at least `SERVER_FLOOR` BTC
 * in Supabase (`order_wall_snapshots`). The app reads those rows, applies a
 * one-minute anti-spoof rule (a bucket counts for the least it held in two
 * consecutive snapshots) and sums the exchanges, then lays its own finer
 * 10-second columns over them wherever it was recording itself.
 *
 * Pure and dependency-free: the Worker imports it relatively, so it takes no
 * value imports through the `@/` alias.
 */
import type { WallColumn } from "./walls";

/** One snapshot a minute. */
export const SERVER_SPAN_MS = 60_000;
/** Buckets under this are not stored (the same floor the browser records). */
export const SERVER_FLOOR = 10;
/** Base bucket, as in the browser: $10. */
export const SERVER_STEP = 10;
/** Exchanges the recorder snapshots, as stored in the `exchange` column. */
export type ServerExchange = "binance" | "coinbase";

/**
 * A book as flat `[price, qty, price, qty, …]` per side. Flat on purpose: the
 * recorder runs on a 10ms CPU budget, and building 10,000 two-element arrays
 * from a cold start cost several of those milliseconds.
 */
export interface BookLevels {
  bids: number[];
  asks: number[];
}

/** Binance `/api/v3/depth`: `{ bids: [["price","qty"], …], asks }`. */
export function parseBinanceDepth(json: unknown): BookLevels {
  const j = json as { bids?: Array<[string, string]>; asks?: Array<[string, string]> };
  const side = (arr: Array<[string, string]> | undefined): number[] => {
    const out: number[] = [];
    if (Array.isArray(arr)) for (const l of arr) out.push(+l[0], +l[1]);
    return out;
  };
  return { bids: side(j?.bids), asks: side(j?.asks) };
}

/** Coinbase Advanced Trade's public `market/product_book`. */
export function parseCoinbaseBook(json: unknown): BookLevels {
  const b = (json as { pricebook?: { bids?: Array<{ price: string; size: string }>; asks?: Array<{ price: string; size: string }> } })
    ?.pricebook;
  const side = (arr: Array<{ price: string; size: string }> | undefined): number[] => {
    const out: number[] = [];
    if (Array.isArray(arr)) for (const l of arr) out.push(+l.price, +l.size);
    return out;
  };
  return { bids: side(b?.bids), asks: side(b?.asks) };
}

/**
 * A book reduced to what is stored: $10 buckets of at least `floor`, within
 * `nearPct` of the mid, flattened to `[bucket, qty, bucket, qty, …]`.
 */
export function snapshotOf(
  book: BookLevels,
  step = SERVER_STEP,
  floor = SERVER_FLOOR,
  nearPct = 0.3,
): { bids: number[]; asks: number[]; mid: number | null } {
  let bb = -Infinity;
  let ba = Infinity;
  for (let i = 0; i < book.bids.length; i += 2) if (book.bids[i] > bb) bb = book.bids[i];
  for (let i = 0; i < book.asks.length; i += 2) if (book.asks[i] < ba) ba = book.asks[i];
  const mid = Number.isFinite(bb) && Number.isFinite(ba) ? (bb + ba) / 2 : null;
  if (mid === null) return { bids: [], asks: [], mid };
  const lo = mid * (1 - nearPct);
  const hi = mid * (1 + nearPct);
  const reduce = (flat: number[]) => {
    const m = new Map<number, number>();
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const p = flat[i];
      const q = flat[i + 1];
      // NaN fails both comparisons, so a malformed level is skipped too.
      if (!(p >= lo && p <= hi) || !(q > 0)) continue;
      const b = Math.round(Math.floor(p / step + 1e-9) * step * 1e8) / 1e8;
      m.set(b, (m.get(b) ?? 0) + q);
    }
    const out: number[] = [];
    for (const [b, q] of [...m].sort((x, y) => x[0] - y[0])) if (q >= floor) out.push(b, Math.round(q * 100) / 100);
    return out;
  };
  return { bids: reduce(book.bids), asks: reduce(book.asks), mid };
}

/** A stored row, as read back. */
export interface ServerRow {
  t: number;
  exchange: string;
  bids: number[];
  asks: number[];
}

/**
 * Server rows already held plus a freshly fetched batch: one row per
 * exchange and minute (the fresh copy wins), oldest first, nothing older than
 * `cutoff`. The feed re-asks the server for what it lacks while it runs, not
 * only when it starts, so a tab left in the background keeps its history.
 */
export function appendServerRows(held: ServerRow[], fresh: ServerRow[], cutoff: number): ServerRow[] {
  const byKey = new Map<string, ServerRow>();
  for (const r of [...held, ...fresh]) if (r.t >= cutoff) byKey.set(r.exchange + ":" + r.t, r);
  return [...byKey.values()].sort((a, b) => a.t - b.t || a.exchange.localeCompare(b.exchange));
}

/**
 * The prices a stored snapshot reached: from its lowest bid bucket to its
 * highest ask bucket. The rows keep only buckets of `SERVER_FLOOR` or more,
 * so this is a little inside the book's real reach (about ±$2000), which errs
 * the safe way: a deeper wall is never read as pulled by a book that did not
 * see that far. A side with nothing stored reaches no further than the other.
 */
function reachOf(r: ServerRow): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < r.bids.length; i += 2) lo = Math.min(lo, r.bids[i]);
  for (let i = 0; i < r.asks.length; i += 2) hi = Math.max(hi, r.asks[i]);
  if (lo === Infinity) {
    for (let i = 0; i < r.asks.length; i += 2) lo = Math.min(lo, r.asks[i]);
  }
  if (hi === -Infinity) {
    for (let i = 0; i < r.bids.length; i += 2) hi = Math.max(hi, r.bids[i]);
  }
  return [lo, hi];
}

function toMap(flat: number[]): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i + 1 < flat.length; i += 2) m.set(flat[i], flat[i + 1]);
  return m;
}

function flatOf(m: Map<number, number>): number[] {
  const out: number[] = [];
  for (const [b, q] of m) out.push(b, q);
  return out;
}

/**
 * Rows → heatmap columns. Per exchange, a bucket counts for the least it held
 * in this snapshot and the one a minute before (it has rested at least that
 * long; a wall that flashed in one snapshot never shows), and a snapshot with
 * no predecessor a minute earlier counts for nothing. Then the exchanges
 * asked for are summed per minute. Each column stands for `SERVER_SPAN_MS`.
 */
export function serverColumns(rows: ServerRow[], exchanges: ReadonlySet<string>, floor = SERVER_FLOOR): WallColumn[] {
  const byEx = new Map<string, ServerRow[]>();
  for (const r of rows) {
    if (!exchanges.has(r.exchange)) continue;
    const arr = byEx.get(r.exchange) ?? [];
    arr.push(r);
    byEx.set(r.exchange, arr);
  }
  const sums = new Map<number, { bids: Map<number, number>; asks: Map<number, number>; lo: number; hi: number }>();
  for (const arr of byEx.values()) {
    arr.sort((a, b) => a.t - b.t);
    for (let i = 1; i < arr.length; i++) {
      const prev = arr[i - 1];
      const cur = arr[i];
      if (cur.t - prev.t > 1.5 * SERVER_SPAN_MS) continue;
      const slot = sums.get(cur.t) ?? { bids: new Map(), asks: new Map(), lo: -Infinity, hi: Infinity };
      // Only prices every snapshot behind the column reached say anything.
      for (const r of [prev, cur]) {
        const [lo, hi] = reachOf(r);
        slot.lo = Math.max(slot.lo, lo);
        slot.hi = Math.min(slot.hi, hi);
      }
      for (const side of ["bids", "asks"] as const) {
        const before = toMap(prev[side]);
        const now = toMap(cur[side]);
        for (const [b, q] of now) {
          const p = before.get(b);
          if (p === undefined) continue;
          const stable = Math.min(p, q);
          slot[side].set(b, (slot[side].get(b) ?? 0) + stable);
        }
      }
      sums.set(cur.t, slot);
    }
  }
  const out: WallColumn[] = [];
  for (const [t, s] of [...sums].sort((a, b) => a[0] - b[0])) {
    const keep = (m: Map<number, number>) => new Map([...m].filter(([, q]) => q >= floor));
    out.push({ t, bids: flatOf(keep(s.bids)), asks: flatOf(keep(s.asks)), span: SERVER_SPAN_MS, lo: s.lo, hi: s.hi });
  }
  return out;
}

/**
 * The device's own columns laid over the server's: a server column is dropped
 * wherever a local one falls within a minute of it, since the local record is
 * finer (10s) and filtered more strictly. Sorted by time.
 */
export function mergeHistory(local: WallColumn[], server: WallColumn[]): WallColumn[] {
  if (server.length === 0) return local;
  const times = local.map((c) => c.t).sort((a, b) => a - b);
  const covered = (t: number) => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (times[m] < t - SERVER_SPAN_MS) lo = m + 1;
      else hi = m;
    }
    return lo < times.length && times[lo] <= t + SERVER_SPAN_MS;
  };
  const kept = server.filter((c) => !covered(c.t));
  return [...local, ...kept].sort((a, b) => a.t - b.t);
}

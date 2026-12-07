/**
 * Order-book walls ("barreras"): resting limit orders large enough to matter,
 * grouped into price buckets, filtered for orders that have actually rested,
 * and recorded over time so the chart can draw where they stood.
 *
 * Pure and tested; the socket and the chart live elsewhere.
 */

/** A side of the book as bucket price → quantity in the base asset. */
export type Buckets = Map<number, number>;

/** The bucket a price falls in: the bucket's lower edge. */
export function bucketOf(price: number, step: number): number {
  // Rounded so 0.1-style steps do not leave 48099.99999 behind.
  return Math.round(Math.floor(price / step + 1e-9) * step * 1e8) / 1e8;
}

/** Sum a side of the book into buckets of `step`. */
export function bucketize(levels: Map<number, number>, step: number): Buckets {
  const out: Buckets = new Map();
  for (const [p, q] of levels) {
    const b = bucketOf(p, step);
    out.set(b, (out.get(b) ?? 0) + q);
  }
  return out;
}

/**
 * Sum a side of the book into buckets of `step`, keeping only prices inside
 * [lo, hi]. A full book (Coinbase sends every level) reaches from a cent to
 * millions of dollars, and a lowball bid at $0.01 is not a wall anyone trades
 * against; it would also land in the history as a column of noise.
 */
export function bucketizeNear(levels: Map<number, number>, step: number, lo: number, hi: number): Buckets {
  const out: Buckets = new Map();
  for (const [p, q] of levels) {
    if (p < lo || p > hi) continue;
    const b = bucketOf(p, step);
    out.set(b, (out.get(b) ?? 0) + q);
  }
  return out;
}

/** Bucket maps summed, for a book aggregated across exchanges. */
export function mergeBuckets(...sides: Buckets[]): Buckets {
  const out: Buckets = new Map();
  for (const side of sides) for (const [b, q] of side) out.set(b, (out.get(b) ?? 0) + q);
  return out;
}

/**
 * The size the colour scale tops out at when it follows the screen ("Auto"):
 * the biggest wall in view, so the strongest wall shown is always the
 * brightest. Never at or under the minimum, where every wall would be maxed.
 */
export function autoMaxQty(sizes: Iterable<number>, minQty: number, blueAt = BLUE_QTY): number {
  let max = 0;
  // Blue walls sit off the green ramp, so they do not set its top: one 2k
  // wall in view would otherwise dim every green one to the bottom shade.
  for (const q of sizes) if (q > max && q < blueAt) max = q;
  return Math.max(max, minQty * 1.5);
}

/**
 * Display steps for a base step: 1, 2, 5, 10, 20, 50… times it, so every
 * display bucket is a whole number of base buckets and re-bucketing is exact.
 */
export function displayStep(baseStep: number, pxPerPrice: number, minRowPx: number): number {
  const mults = [1, 2, 5];
  for (let k = 1; k < 1e9; k *= 10) {
    for (const m of mults) {
      const step = baseStep * m * k;
      if (step * pxPerPrice >= minRowPx) return step;
    }
  }
  return baseStep;
}

/**
 * Anti-spoof filter. Each base bucket is sampled once a second, and what it
 * counts for is the *least* it held over the last `minAge`: an order has to
 * rest that long before it shows at all, and the part of a wall that was
 * pulled or eaten stops counting the moment it goes. A bucket that emptied
 * starts again from zero.
 */
export class StableTracker {
  /** Bucket → samples [time, qty], oldest first, inside the window. */
  private samples = new Map<number, Array<[number, number]>>();
  /** Bucket → when it last went from empty to holding something. */
  private since = new Map<number, number>();

  private windowMs: number;

  constructor(windowMs: number) {
    this.windowMs = windowMs;
  }

  setWindow(ms: number): void {
    this.windowMs = ms;
  }

  sample(t: number, buckets: Buckets): void {
    for (const b of this.samples.keys()) {
      if (!buckets.has(b)) {
        this.samples.delete(b);
        this.since.delete(b);
      }
    }
    const cutoff = t - this.windowMs;
    for (const [b, q] of buckets) {
      let arr = this.samples.get(b);
      if (!arr) {
        arr = [];
        this.samples.set(b, arr);
        this.since.set(b, t);
      }
      arr.push([t, q]);
      // Keep one sample at or before the cutoff: it is what the bucket held
      // when the window opened.
      while (arr.length > 1 && arr[1][0] <= cutoff) arr.shift();
    }
  }

  /** Each bucket's resting quantity at `t`; buckets younger than the window are left out. */
  stable(t: number): Buckets {
    const out: Buckets = new Map();
    const cutoff = t - this.windowMs;
    for (const [b, arr] of this.samples) {
      if ((this.since.get(b) ?? t) > cutoff) continue;
      let min = Infinity;
      for (const [, q] of arr) if (q < min) min = q;
      if (min > 0 && Number.isFinite(min)) out.set(b, min);
    }
    return out;
  }
}

/** One recorded moment: the walls on each side, flattened [price, qty, price, qty…]. */
export interface WallColumn {
  t: number;
  bids: number[];
  asks: number[];
  /** How long the column stands for, in ms; unset means the browser's 10s. */
  span?: number;
  /**
   * The price range the column's book reached, when it did not reach the
   * whole band the walls are drawn over. Outside it the column says nothing,
   * so it does not count as the wall being gone. Set on server columns: the
   * recorder sees about ±$2000 of the book (Binance's 5000 levels, Coinbase's
   * 1000), the browser a far deeper one.
   */
  lo?: number;
  hi?: number;
}

/** Flatten the buckets holding at least `floor` into a column. */
export function toColumn(t: number, bids: Buckets, asks: Buckets, floor: number): WallColumn {
  const flat = (m: Buckets) => {
    const out: number[] = [];
    for (const [p, q] of m) if (q >= floor) out.push(p, Math.round(q * 100) / 100);
    return out;
  };
  return { t, bids: flat(bids), asks: flat(asks) };
}

/**
 * Walls of a column re-bucketed for display: only base buckets of at least
 * `minQty` count (a wall is an order that size, not a busy stretch of book),
 * then summed into `step`. Both sides go in one map; they cannot share a
 * bucket except at the spread, where adding them is what the screen shows.
 */
export function columnCells(col: WallColumn, step: number, minQty: number): Buckets {
  const out: Buckets = new Map();
  for (const flat of [col.bids, col.asks]) {
    for (let i = 0; i < flat.length; i += 2) {
      const q = flat[i + 1];
      if (q < minQty) continue;
      const b = bucketOf(flat[i], step);
      out.set(b, (out.get(b) ?? 0) + q);
    }
  }
  return out;
}

/** The colour ramp: dark teal at `minQty`, bright green toward `maxQty`, yellow past it. */
/**
 * TapeSurf's heatmap colours: one green ramp for bids and asks alike, from a
 * dim green for walls near the minimum to a bright one at the top of the
 * scale, and a solid blue for anything of `BLUE_QTY` or more (the 1k+ walls).
 */
const RAMP: Array<[number, [number, number, number]]> = [
  [0, [22, 46, 28]],
  [0.5, [24, 104, 46]],
  [1, [20, 190, 64]],
];
/** Default top of the range: walls of at least this many BTC are drawn blue. */
export const BLUE_QTY = 1000;
const BLUE: [number, number, number] = [10, 132, 255];

/**
 * A wall's fill: blue from `blueAt` (the top of TapeSurf's sensitivity range,
 * the "Blue from" setting), otherwise the green ramp at `t`.
 */
export function wallColor(qty: number, t: number, blueAt = BLUE_QTY): string {
  if (qty >= blueAt) return `rgb(${BLUE[0]}, ${BLUE[1]}, ${BLUE[2]})`;
  return rampColor(t, 1);
}

/** 0..1 position of `qty` between minQty and maxQty, on a log scale. */
export function intensity(qty: number, minQty: number, maxQty: number): number {
  if (qty <= minQty) return 0;
  if (qty >= maxQty) return 1;
  return Math.log(qty / minQty) / Math.log(maxQty / minQty);
}

export function rampColor(t: number, alpha = 1): string {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < RAMP.length; i++) {
    const [t1, c1] = RAMP[i];
    const [t0, c0] = RAMP[i - 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * f));
      return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
    }
  }
  const c = RAMP[RAMP.length - 1][1];
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

/** A quantity as a cell label: whole units, "1.2k" past a thousand. */
export function qtyLabel(q: number): string {
  if (q >= 10000) return `${Math.round(q / 1000)}k`;
  if (q >= 1000) return `${(q / 1000).toFixed(1)}k`;
  return String(Math.round(q));
}

/** Drop columns older than `keepMs` before `now`. Columns are in time order. */
export function pruneColumns(cols: WallColumn[], now: number, keepMs: number): WallColumn[] {
  const cutoff = now - keepMs;
  let i = 0;
  while (i < cols.length && cols[i].t < cutoff) i++;
  return i === 0 ? cols : cols.slice(i);
}

/**
 * Chart x of an epoch-ms time, by the bar it falls in: lightweight-charts maps
 * only bar times, so a moment inside a bar is placed by its fraction of the
 * bar's length, past the last bar by extrapolating. Bars are `tfSec` apart;
 * a bar's logical index is its centre, its span ±0.5.
 */
export function logicalAt(barTimes: ArrayLike<number>, tfSec: number, tMs: number): number | null {
  const n = barTimes.length;
  if (n === 0) return null;
  const t = tMs / 1000;
  if (t < barTimes[0]) return null;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (barTimes[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const frac = (t - barTimes[lo]) / tfSec;
  // Inside a hole in the bars (an exchange outage) a time stays in its bar.
  return lo - 0.5 + (lo < n - 1 ? Math.min(1, frac) : frac);
}

/** One column of the heatmap as placed on screen: its time, its x span and its cells. */
export interface PlacedColumn {
  t: number;
  x0: number;
  x1: number;
  cells: Iterable<[number, number]>;
  /** The column's own span (a server column stands for a minute). */
  span?: number;
  /** Prices the column saw (`WallColumn.lo`/`hi`); unset means all of them. */
  lo?: number;
  hi?: number;
}

/** A wall drawn as one block: a price bucket held from x0 to x1. */
export interface WallRun {
  b: number;
  x0: number;
  x1: number;
  /** Width-weighted average size over the run: the block's colour. */
  q: number;
  /** Size in the last column of the run: the number written on it. */
  qLast: number;
}

/**
 * Joins a bucket's cells across columns into one run for as long as the wall
 * stands, **whatever its size does**, bridging absences of up to `gapMs`.
 *
 * A real wall is never steady: orders are added and partly filled, and a 200
 * BTC wall that dips under the minimum for one 10s column comes back on the
 * next. Breaking the run on a size change of more than 15%, or on any missing
 * column, cut a live wall into dozens of slivers a pixel or two wide, each
 * with its own shade, which on a 5m chart read as a barcode, not a block.
 *
 * Absence is only counted over time that was **recorded**: a stretch between
 * two columns longer than `noDataMs` means nothing was recording (the app was
 * closed, the phone asleep), so it says nothing about the wall, and a wall
 * present on both sides of it is still one block. Only absence the recorder
 * actually saw, beyond `gapMs`, ends a run: the wall was pulled or filled.
 */
export function joinRuns(cols: Iterable<PlacedColumn>, gapMs: number, noDataMs = Infinity): WallRun[] {
  interface Open { r: WallRun; missing: number; sum: number; width: number }
  const open = new Map<number, Open>();
  const done: WallRun[] = [];
  const close = (o: Open) => {
    o.r.q = o.width > 0 ? o.sum / o.width : o.r.qLast;
    done.push(o.r);
  };
  let prevT: number | null = null;
  let prevSpan = 0;
  for (const col of cols) {
    const dt = prevT === null ? 0 : col.t - prevT;
    // Columns a minute apart (the server's) are recorded time, not a gap, and
    // one snapshot missing from them is bridged like a short absence.
    const span = Math.max(prevSpan, col.span ?? 0);
    const seenMs = dt > Math.max(noDataMs, 3 * span) ? 0 : dt;
    const gap = Math.max(gapMs, 2.5 * span);
    prevT = col.t;
    prevSpan = col.span ?? 0;
    const w = Math.max(0, col.x1 - col.x0);
    const seen = new Set<number>();
    for (const [b, q] of col.cells) {
      seen.add(b);
      const o = open.get(b);
      if (o && o.missing + seenMs <= gap) {
        o.r.x1 = col.x1;
        o.r.qLast = q;
        o.missing = 0;
        o.sum += q * w;
        o.width += w;
        continue;
      }
      if (o) close(o);
      open.set(b, { r: { b, x0: col.x0, x1: col.x1, q, qLast: q }, missing: 0, sum: q * w, width: w });
    }
    for (const [b, o] of open) {
      if (seen.has(b)) continue;
      // A column that did not reach this price saw nothing here either way.
      if ((col.lo !== undefined && b < col.lo) || (col.hi !== undefined && b > col.hi)) continue;
      o.missing += seenMs;
      if (o.missing > gap) {
        close(o);
        open.delete(b);
      }
    }
  }
  for (const o of open.values()) close(o);
  return done;
}

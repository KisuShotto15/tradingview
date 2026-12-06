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
const RAMP: Array<[number, [number, number, number]]> = [
  [0, [10, 62, 58]],
  [0.35, [18, 150, 128]],
  [0.75, [40, 235, 130]],
  [1, [255, 225, 77]],
];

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

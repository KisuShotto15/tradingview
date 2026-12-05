/**
 * Visible Range Volume Profile: how much volume traded at each price over the
 * bars currently on screen, as TradingView's VRVP draws it.
 *
 * Pure and dependency-free. The chart passes the visible slice of its candles
 * and draws the result; nothing here knows about pixels.
 *
 * We only have each bar's OHLCV, not its trades, so a bar's volume is spread
 * over the rows its high–low range covers, in proportion to how much of each
 * row it overlaps (TradingView does the same from a lower timeframe's bars).
 * A bar whose high equals its low puts all of it in the row holding that price.
 */

export interface ProfileCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ProfileRow {
  /** Price range of the row, `lo` inclusive. */
  lo: number;
  hi: number;
  /** Volume of bars that closed at or above their open. */
  up: number;
  /** Volume of bars that closed below their open. */
  down: number;
}

export interface VolumeProfile {
  rows: ProfileRow[];
  /** Index of the row with the most volume: the Point of Control. */
  poc: number;
  /** Price at the middle of the POC row. */
  pocPrice: number;
  /** First and last row index of the value area, inclusive. */
  vaLow: number;
  vaHigh: number;
  /** Largest row total, for scaling the bars. */
  maxTotal: number;
}

const total = (r: ProfileRow) => r.up + r.down;

/**
 * The profile of `candles`, split into `rowCount` equal price rows between
 * their lowest low and highest high. `valueAreaPct` (0..100) is the share of
 * the volume the value area holds. Null when there is nothing to profile.
 */
export function volumeProfile(
  candles: readonly ProfileCandle[],
  rowCount: number,
  valueAreaPct = 70,
): VolumeProfile | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) {
    if (!Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  const n = Math.max(1, Math.floor(rowCount));
  // A perfectly flat range still needs a row height to divide by.
  if (hi <= lo) {
    const pad = Math.abs(lo) * 1e-6 || 1e-6;
    lo -= pad;
    hi += pad;
  }
  const step = (hi - lo) / n;
  const rows: ProfileRow[] = Array.from({ length: n }, (_, i) => ({
    lo: lo + i * step,
    hi: i === n - 1 ? hi : lo + (i + 1) * step,
    up: 0,
    down: 0,
  }));
  const rowOf = (p: number) => Math.min(n - 1, Math.max(0, Math.floor((p - lo) / step)));

  let sum = 0;
  for (const c of candles) {
    const v = c.volume;
    if (!(v > 0) || !Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    const isUp = c.close >= c.open;
    sum += v;
    const span = c.high - c.low;
    const a = rowOf(c.low);
    const b = rowOf(c.high);
    if (span <= 0 || a === b) {
      if (isUp) rows[a].up += v;
      else rows[a].down += v;
      continue;
    }
    for (let i = a; i <= b; i++) {
      const overlap = Math.min(c.high, rows[i].hi) - Math.max(c.low, rows[i].lo);
      if (overlap <= 0) continue;
      const share = (v * overlap) / span;
      if (isUp) rows[i].up += share;
      else rows[i].down += share;
    }
  }
  if (sum <= 0) return null;

  let poc = 0;
  let maxTotal = 0;
  for (let i = 0; i < n; i++) {
    const t = total(rows[i]);
    if (t > maxTotal) {
      maxTotal = t;
      poc = i;
    }
  }

  // Value area: grow from the POC, one row at a time, toward whichever
  // neighbour holds more volume, until it holds `valueAreaPct` of the total.
  const target = (sum * Math.min(100, Math.max(0, valueAreaPct))) / 100;
  let vaLow = poc;
  let vaHigh = poc;
  let acc = maxTotal;
  while (acc < target && (vaLow > 0 || vaHigh < n - 1)) {
    const below = vaLow > 0 ? total(rows[vaLow - 1]) : -1;
    const above = vaHigh < n - 1 ? total(rows[vaHigh + 1]) : -1;
    if (above >= below) {
      vaHigh++;
      acc += above;
    } else {
      vaLow--;
      acc += below;
    }
  }

  return {
    rows,
    poc,
    pocPrice: (rows[poc].lo + rows[poc].hi) / 2,
    vaLow,
    vaHigh,
    maxTotal,
  };
}

/** The candles a logical range covers, clamped to the array. */
export function visibleSlice<T>(candles: readonly T[], from: number, to: number): T[] {
  if (candles.length === 0 || !Number.isFinite(from) || !Number.isFinite(to)) return [];
  const a = Math.max(0, Math.ceil(from));
  const b = Math.min(candles.length - 1, Math.floor(to));
  return b < a ? [] : candles.slice(a, b + 1);
}

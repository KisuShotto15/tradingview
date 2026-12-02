/**
 * Wheel zoom over a price axis.
 *
 * Pure so it can be tested; `PriceChart` feeds it the scale's visible range,
 * the price under the cursor and the wheel factor.
 *
 * Log scales need care because lightweight-charts is asymmetric there:
 * `getVisibleRange()` converts its internal range back to prices, but
 * `setVisibleRange()` stores whatever it is given *as the internal log-space
 * range*, unconverted. Handing it prices (~60000 for BTC) put the scale at
 * 10^60000 and drew nothing at all — the "the candles vanish when I wheel the
 * axis" report, on a chart with "L" switched on. So on a log scale the zoom is
 * done in log space (a wheel notch is a percentage, as it should be there) and
 * the result is converted with the library's own formula before it goes back.
 */

export interface PriceRange {
  from: number;
  to: number;
}

/** Span limits, as multiples of the data's own span. */
export const MIN_SPAN_FACTOR = 0.03;
export const MAX_SPAN_FACTOR = 30;

/** Zoom factor for one wheel event: >1 zooms out, <1 zooms in. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const dy = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 100 : deltaY;
  return Math.exp(Math.max(-100, Math.min(100, dy)) * 0.001);
}

function scaleAround(range: PriceRange, focus: number, k: number, base: number): PriceRange {
  let from = focus - (focus - range.from) * k;
  let to = focus + (range.to - focus) * k;
  const span = to - from;
  const lim = Math.min(Math.max(span, base * MIN_SPAN_FACTOR), base * MAX_SPAN_FACTOR);
  if (lim !== span) {
    // Shrink or grow about the focus, keeping it at the same height on the
    // axis. Re-centring on the midpoint instead let a capped range drift off
    // the focus, after which every notch pushed it further away.
    from = focus - (focus - from) * (lim / span);
    to = from + lim;
  }
  return { from, to };
}

/**
 * The new visible range in prices. `dataSpan` is the high–low span of the
 * data the pane shows (or, lacking one, the span when zooming began); it
 * bounds the result so a spinning wheel cannot overshoot to a range where
 * nothing is drawn.
 */
export function zoomPriceRange(
  range: PriceRange,
  focus: number,
  k: number,
  dataSpan: number,
  log: boolean,
): PriceRange | null {
  if (!(range.to > range.from) || !Number.isFinite(focus) || !(dataSpan > 0)) return null;
  if (!log) return scaleAround(range, focus, k, dataSpan);
  if (range.from <= 0 || focus <= 0) return null;
  const L = (p: number) => Math.log10(p);
  // A data span in log units: the ratio of its extremes around the focus.
  const logBase = L(focus + dataSpan / 2) - L(Math.max(focus - dataSpan / 2, focus * 1e-6));
  const r = scaleAround({ from: L(range.from), to: L(range.to) }, L(focus), k, logBase);
  return { from: 10 ** r.from, to: 10 ** r.to };
}

/** lightweight-charts' `logFormulaForPriceRange`, for a range in prices. */
export function libLogFormula(range: PriceRange): { logicalOffset: number; coordOffset: number } {
  const diff = Math.abs(range.to - range.from);
  if (diff >= 1 || diff < 1e-15) return { logicalOffset: 4, coordOffset: 0.0001 };
  const digits = Math.ceil(Math.abs(Math.log10(diff)));
  const logicalOffset = 4 + digits;
  return { logicalOffset, coordOffset: 1 / 10 ** logicalOffset };
}

/** lightweight-charts' `toLog`: a price as the internal value a log scale stores. */
export function toLibLog(price: number, f: { logicalOffset: number; coordOffset: number }): number {
  const m = Math.abs(price);
  if (m < 1e-15) return 0;
  const res = Math.log10(m + f.coordOffset) + f.logicalOffset;
  return price < 0 ? -res : res;
}

/** What to pass to `setVisibleRange` so the scale shows `range` (prices). */
export function rangeForSetVisibleRange(range: PriceRange, log: boolean, formulaRange: PriceRange): PriceRange {
  if (!log) return range;
  const f = libLogFormula(formulaRange);
  return { from: toLibLog(range.from, f), to: toLibLog(range.to, f) };
}

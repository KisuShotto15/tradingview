/**
 * Highest high and lowest low among the bars on screen, for TradingView's
 * "High and low price lines". Pure so it can be tested; PriceChart draws the
 * two levels as dotted price lines and re-asks on every pan, zoom and tick.
 */
export interface HighLowBar {
  high: number;
  low: number;
}

/**
 * `from`/`to` are the time scale's logical range: fractional, and running past
 * either end of the data when the view has empty space beside the series.
 * Returns null when no bar is in view.
 */
export function visibleHighLow(
  bars: readonly HighLowBar[],
  from: number,
  to: number,
): { high: number; low: number } | null {
  if (bars.length === 0 || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  const a = Math.max(0, Math.ceil(Math.min(from, to)));
  const b = Math.min(bars.length - 1, Math.floor(Math.max(from, to)));
  if (a > b) return null;
  let high = -Infinity;
  let low = Infinity;
  for (let i = a; i <= b; i++) {
    const bar = bars[i];
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
  }
  return Number.isFinite(high) && Number.isFinite(low) ? { high, low } : null;
}

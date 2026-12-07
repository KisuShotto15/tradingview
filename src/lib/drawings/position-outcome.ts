/**
 * How a long/short position drawing has played out over the candles drawn
 * under it, as TradingView shows it: once price reaches the entry, the box
 * shades the stretch between the entry and the current price and draws a
 * dashed line from the fill to the current bar; when the stop or the target
 * is touched, the trade is over and both stop there.
 *
 * Pure, so the rules are tested rather than eyeballed:
 * - the fill is the first bar at or after `timeA` whose range holds the entry;
 * - from the bar after it, a bar touching the stop or the target closes the
 *   trade at that level, the stop first when one bar touches both (the
 *   conservative reading, as the backtest engine does);
 * - only bars that open before the box's right edge count;
 * - while still open, the trade is marked at the last such bar's close.
 */

export interface OutcomeCandle {
  time: number;
  high: number;
  low: number;
  close: number;
}

export interface PositionLike {
  kind: "long" | "short";
  entry: number;
  stop: number;
  target: number;
  timeA: number;
  timeB: number;
}

export interface PositionOutcome {
  fillTime: number;
  exitTime: number;
  exitPrice: number;
  /** How the trade ended, or null while it is still running. */
  closedBy: "stop" | "target" | null;
}

export function positionOutcome(d: PositionLike, candles: readonly OutcomeCandle[]): PositionOutcome | null {
  const start = Math.min(d.timeA, d.timeB);
  const end = Math.max(d.timeA, d.timeB);
  const long = d.kind === "long";
  let i = lowerBound(candles, start);
  for (; i < candles.length && candles[i].time < end; i++) {
    if (candles[i].low <= d.entry && d.entry <= candles[i].high) break;
  }
  if (i >= candles.length || candles[i].time >= end) return null;
  const fill = candles[i];
  let last = fill;
  for (let j = i + 1; j < candles.length && candles[j].time < end; j++) {
    const c = candles[j];
    const hitStop = long ? c.low <= d.stop : c.high >= d.stop;
    const hitTarget = long ? c.high >= d.target : c.low <= d.target;
    if (hitStop) return { fillTime: fill.time, exitTime: c.time, exitPrice: d.stop, closedBy: "stop" };
    if (hitTarget) return { fillTime: fill.time, exitTime: c.time, exitPrice: d.target, closedBy: "target" };
    last = c;
  }
  return { fillTime: fill.time, exitTime: last.time, exitPrice: last.close, closedBy: null };
}

function lowerBound(candles: readonly OutcomeCandle[], t: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

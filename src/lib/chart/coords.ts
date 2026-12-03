/**
 * Time / pixel coordinate helpers that support extrapolation past the last
 * candle. Lightweight-charts' built-in `timeToCoordinate` and `coordinateToTime`
 * return null for positions outside the data range, but for drawings we want
 * to place anchors in the "future" zone of the right-offset area.
 */

import type { IChartApi, UTCTimestamp } from "lightweight-charts";
import type { Candle, Timeframe } from "@/lib/binance/types";

export function timeframeToSeconds(tf: Timeframe): number {
  const map: Record<Timeframe, number> = {
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "6h": 21600,
    "8h": 28800,
    "12h": 43200,
    "1d": 86400,
    "3d": 259200,
    "1w": 604800,
    "1M": 2592000,
  };
  return map[tf] ?? 60;
}

/**
 * Short label for a timeframe, matching TradingView's casing convention:
 * minutes/hours keep their lowercase unit (1m, 4h) while day/week/month
 * collapse to a single uppercase letter (D, W, M) — so a CSS `uppercase`
 * transform on this string (as some callers used to apply blindly) doesn't
 * turn "1m"/"4h" into "1M"/"4H", which reads as months/nonsense.
 */
export function timeframeLabel(tf: Timeframe): string {
  const map: Record<Timeframe, string> = {
    "1m": "1m",
    "3m": "3m",
    "5m": "5m",
    "15m": "15m",
    "30m": "30m",
    "1h": "1h",
    "2h": "2h",
    "4h": "4h",
    "6h": "6h",
    "8h": "8h",
    "12h": "12h",
    "1d": "D",
    "3d": "3D",
    "1w": "W",
    "1M": "M",
  };
  return map[tf] ?? tf;
}

/**
 * Convert a pixel x-coordinate to a unix-second timestamp. Handles positions
 * past the last candle by extrapolating using the timeframe's interval.
 */
export function xToTime(
  chart: IChartApi,
  x: number,
  candles: Candle[],
  intervalSec: number,
): number | null {
  if (candles.length === 0) return null;
  const logical = chart.timeScale().coordinateToLogical(x);
  if (logical === null) return null;
  const lastIdx = candles.length - 1;
  if (logical >= 0 && logical <= lastIdx) {
    // Sub-bar precision: interpolate between neighboring candle timestamps
    // so brush strokes don't snap to candle boundaries (staircase effect).
    const i = Math.min(Math.floor(logical), lastIdx - 1);
    const frac = logical - i;
    return candles[i].time + frac * (candles[i + 1].time - candles[i].time);
  }
  if (logical > lastIdx) {
    const barsAhead = logical - lastIdx;
    return candles[lastIdx].time + barsAhead * intervalSec;
  }
  // logical < 0
  const barsBefore = -logical;
  return candles[0].time - barsBefore * intervalSec;
}

/**
 * `timeScale().logicalToCoordinate` for any logical index, fractional included.
 *
 * The library only maps **whole** indexes: for a fractional one it returns 0,
 * the left edge of the plot, with no error. A drawing anchored on a 5m bar
 * sits between two bars of a 15m or 1h chart, so every anchor that fell
 * mid-bar was drawn at x = 0 — a long/short drawn on 5m stretched from the
 * left edge of the chart once the timeframe went up. Interpolating between
 * the two neighbouring whole indexes is exact, since bar spacing is uniform.
 */
export function logicalToX(chart: IChartApi, logical: number): number | null {
  const ts = chart.timeScale();
  const lo = Math.floor(logical);
  const x0 = ts.logicalToCoordinate(lo as never) as number | null;
  if (x0 === null) return null;
  const frac = logical - lo;
  if (frac === 0) return x0;
  const x1 = ts.logicalToCoordinate((lo + 1) as never) as number | null;
  return x1 === null ? x0 : x0 + frac * (x1 - x0);
}

/**
 * Convert a unix-second timestamp to a pixel x-coordinate. Handles timestamps
 * past the last candle by using the logical-to-coordinate mapping.
 */
export function timeToX(
  chart: IChartApi,
  t: number,
  candles: Candle[],
  intervalSec: number,
): number | null {
  const direct = chart.timeScale().timeToCoordinate(t as UTCTimestamp);
  if (direct !== null) return direct;
  if (candles.length === 0) return null;
  const first = candles[0];
  const last = candles[candles.length - 1];
  if (t > last.time) {
    const barsAhead = (t - last.time) / intervalSec;
    return logicalToX(chart, candles.length - 1 + barsAhead);
  }
  if (t < first.time) {
    const barsBefore = (first.time - t) / intervalSec;
    return logicalToX(chart, -barsBefore);
  }
  // A time between two candles: a brush stroke, or an anchor placed on a lower
  // timeframe. Interpolate between the candles around it rather than counting
  // intervals from the first one, which drifts across any gap in the data
  // (a weekend on a stock chart).
  let lo = 0;
  let hi = candles.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= t) lo = mid;
    else hi = mid;
  }
  const span = candles[hi].time - candles[lo].time;
  const logical = span > 0 ? lo + (t - candles[lo].time) / span : lo;
  return logicalToX(chart, logical);
}

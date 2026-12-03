import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import { timeToX } from "@/lib/chart/coords";

export function durationLabel(aTime: number, bTime: number): string {
  const diff = Math.abs(bTime - aTime);
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

/**
 * With Shift held, snap `cur` to a horizontal or vertical line relative to
 * `first` — whichever the drag is closer to, measured in screen pixels (so the
 * decision isn't skewed by price/time having wildly different scales).
 */
export function constrainToAxis(
  chart: IChartApi,
  candleSeries: ISeriesApi<"Candlestick">,
  candles: Candle[],
  intervalSec: number,
  first: { time: number; price: number },
  cur: { time: number; price: number },
): { time: number; price: number } {
  const fx = timeToX(chart, first.time, candles, intervalSec);
  const fy = candleSeries.priceToCoordinate(first.price);
  const cx = timeToX(chart, cur.time, candles, intervalSec);
  const cy = candleSeries.priceToCoordinate(cur.price);
  if (fx === null || fy === null || cx === null || cy === null) return cur;
  return Math.abs(cx - fx) >= Math.abs(cy - fy)
    ? { time: cur.time, price: first.price } // horizontal
    : { time: first.time, price: cur.price }; // vertical
}

/** SMA over an already-computed indicator series. The primitives in
 *  `@/lib/indicators` all read `.close` off candles, so they can't smooth the
 *  RSI's own output. */
export function smaOf(
  src: { time: number; value: number }[],
  period: number,
): { time: number; value: number }[] {
  if (period <= 1) return src;
  const out: { time: number; value: number }[] = [];
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i].value;
    if (i >= period) sum -= src[i - period].value;
    if (i >= period - 1) out.push({ time: src[i].time, value: sum / period });
  }
  return out;
}

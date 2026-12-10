import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import type { LongPositionDrawing, ShortPositionDrawing } from "@/lib/drawings/types";
import type { Candle } from "@/lib/binance/types";
import { logicalToX, timeToX } from "@/lib/chart/coords";
import { positionOutcome } from "@/lib/drawings/position-outcome";

type PositionDrawing = LongPositionDrawing | ShortPositionDrawing;

export const DEFAULT_PROFIT_COLOR = "#26a69a";
export const DEFAULT_LOSS_COLOR = "#ef5350";

export interface PositionBox {
  xA: number;
  xB: number;
  yEntry: number;
  yStop: number;
  yTarget: number;
}

/**
 * Where a long/short sits on screen. Shared by the SVG layer (lines, labels,
 * handles) and the fills primitive under the candles, so the two can never
 * disagree about the box.
 */
export function positionBox(
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  d: PositionDrawing,
  candles: Candle[],
  intervalSec: number,
): PositionBox | null {
  const xA = timeToX(chart, Number(d.timeA), candles, intervalSec);
  const yEntry = series.priceToCoordinate(d.entry);
  const yStop = series.priceToCoordinate(d.stop);
  const yTarget = series.priceToCoordinate(d.target);
  if (xA === null || yEntry === null || yStop === null || yTarget === null) return null;
  const barSpan = Math.max(1, (Number(d.timeB) - Number(d.timeA)) / intervalSec);
  const logicalA = chart.timeScale().coordinateToLogical(xA);
  const xB = logicalA !== null
    ? (logicalToX(chart, logicalA + barSpan) ?? xA + barSpan * 8)
    : (timeToX(chart, Number(d.timeB), candles, intervalSec) ?? xA + 100);
  return { xA, xB, yEntry, yStop, yTarget };
}

export interface PositionProgress {
  /** Top and bottom y of the stretch covered, entry to exit. */
  band: [number, number];
  color: string;
  x1: number;
  x2: number;
  y2: number;
}

/** How the trade has played out over the bars under the box, in pixels. */
export function positionProgress(
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  d: PositionDrawing,
  yEntry: number,
  candles: Candle[],
  intervalSec: number,
): PositionProgress | null {
  const out = positionOutcome(d, candles);
  if (!out) return null;
  const x1 = timeToX(chart, out.fillTime, candles, intervalSec);
  const x2 = timeToX(chart, out.exitTime, candles, intervalSec);
  const y2 = series.priceToCoordinate(out.exitPrice);
  if (x1 === null || x2 === null || y2 === null) return null;
  const isLong = d.kind === "long";
  const winning = isLong ? out.exitPrice >= d.entry : out.exitPrice <= d.entry;
  return {
    band: [Math.min(yEntry, y2), Math.max(yEntry, y2)],
    color: winning ? (d.targetColor ?? DEFAULT_PROFIT_COLOR) : (d.stopColor ?? DEFAULT_LOSS_COLOR),
    x1,
    x2,
    y2,
  };
}

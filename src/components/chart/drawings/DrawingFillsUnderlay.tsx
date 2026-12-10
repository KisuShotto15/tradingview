"use client";

import { useEffect, useRef } from "react";
import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { useChartStore } from "@/lib/store/chart-store";
import { drawingInLayout } from "@/lib/chart/saved-layouts";
import { timeframeToSeconds } from "@/lib/chart/coords";
import { candlesRef as globalCandlesRef } from "@/lib/chart/candles-ref";
import {
  DEFAULT_LOSS_COLOR,
  DEFAULT_PROFIT_COLOR,
  positionBox,
  positionProgress,
} from "@/lib/chart/position-box";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/**
 * The fills of the long/short boxes, painted by the chart itself under the
 * candles (`zOrder: "normal"`, as the order-walls heatmap is). Drawn in the
 * SVG overlay they sat on top of the candles and dimmed them; everything else
 * of the drawing — lines, labels, handles, hit areas — stays in the overlay.
 * The library repaints this with every pan, zoom, tick and axis drag, so the
 * fills move in the same frame as the candles.
 */
class DrawingFillsPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time, SeriesType> | null = null;
  symbol: string;
  private readonly views: IPrimitivePaneView[];

  constructor(symbol: string) {
    this.symbol = symbol;
    // `drawBackground` is what paints before the series in its layer; `draw`
    // paints after it, over the candles.
    const renderer: IPrimitivePaneRenderer = { draw: () => {}, drawBackground: (t) => this.draw(t) };
    this.views = [{ zOrder: (): PrimitivePaneViewZOrder => "normal", renderer: () => renderer }];
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.param = param;
  }

  detached(): void {
    this.param = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  requestUpdate(): void {
    this.param?.requestUpdate();
  }

  private draw(target: Target): void {
    const p = this.param;
    if (!p) return;
    const { drawings } = useDrawingsStore.getState();
    const { activeLayoutId, timeframe } = useChartStore.getState();
    const sec = timeframeToSeconds(timeframe);
    const candles = globalCandlesRef.current;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      for (const d of drawings) {
        if (d.kind !== "long" && d.kind !== "short") continue;
        if (d.symbol !== this.symbol || d.hidden || !drawingInLayout(d, activeLayoutId)) continue;
        const box = positionBox(p.chart, p.series, d, candles, sec);
        if (!box) continue;
        const left = Math.min(box.xA, box.xB);
        const width = Math.abs(box.xB - box.xA);
        const profit = d.targetColor ?? DEFAULT_PROFIT_COLOR;
        const loss = d.stopColor ?? DEFAULT_LOSS_COLOR;
        ctx.fillStyle = `${profit}20`;
        ctx.fillRect(left, Math.min(box.yEntry, box.yTarget), width, Math.abs(box.yTarget - box.yEntry));
        ctx.fillStyle = `${loss}20`;
        ctx.fillRect(left, Math.min(box.yEntry, box.yStop), width, Math.abs(box.yStop - box.yEntry));
        const prog = positionProgress(p.chart, p.series, d, box.yEntry, candles, sec);
        if (prog) {
          ctx.fillStyle = `${prog.color}30`;
          ctx.fillRect(left, prog.band[0], width, prog.band[1] - prog.band[0]);
        }
      }
    });
  }
}

interface Props {
  series: ISeriesApi<SeriesType> | null;
  symbol: string;
}

export function DrawingFillsUnderlay({ series, symbol }: Props) {
  const primRef = useRef<DrawingFillsPrimitive | null>(null);

  useEffect(() => {
    if (!series) return;
    const prim = new DrawingFillsPrimitive(symbol);
    primRef.current = prim;
    series.attachPrimitive(prim);
    const unsubDrawings = useDrawingsStore.subscribe((s, prev) => {
      if (s.drawings !== prev.drawings) prim.requestUpdate();
    });
    const unsubChart = useChartStore.subscribe((s, prev) => {
      if (s.activeLayoutId !== prev.activeLayoutId || s.timeframe !== prev.timeframe) prim.requestUpdate();
    });
    return () => {
      unsubDrawings();
      unsubChart();
      try {
        series.detachPrimitive(prim);
      } catch {
        /* series already removed */
      }
      primRef.current = null;
    };
    // The symbol is pushed in by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series]);

  useEffect(() => {
    const prim = primRef.current;
    if (!prim) return;
    prim.symbol = symbol;
    prim.requestUpdate();
  }, [symbol, series]);

  return null;
}

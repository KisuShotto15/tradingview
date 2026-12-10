"use client";

import { useEffect, useRef, type RefObject } from "react";
import { PriceScaleMode, type IChartApi, type ISeriesApi } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import { rangeForSetVisibleRange, wheelFactor, zoomPriceRange } from "@/lib/chart/price-zoom";
import type { PaneOffset } from "./price-chart-constants";

interface Refs {
  containerRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  candleSeriesRef: RefObject<ISeriesApi<"Candlestick"> | null>;
  candlesRef: RefObject<Candle[]>;
  paneOffsetsRef: RefObject<PaneOffset[]>;
}

/**
 * Mouse wheel over a price axis zooms that pane's scale around the price
 * under the cursor, as TradingView does. The library only wheels the time
 * axis, so the wheel over the axis did nothing. The maths is
 * `@/lib/chart/price-zoom` (tested); `e2e/price-axis-zoom.e2e.cjs` covers it.
 *
 * `onZoomed` runs a frame after each zoom: `setVisibleRange` turns auto scale
 * off inside the library, and the "A" buttons have to be re-read.
 */
export function usePriceAxisWheelZoom(
  { containerRef, chartRef, candleSeriesRef, candlesRef, paneOffsetsRef }: Refs,
  onZoomed: () => void,
) {
  const wheelBaseRef = useRef(new Map<number, { from: number; to: number }>());
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const chart = chartRef.current;
      if (!chart) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x <= chart.timeScale().width()) return; // the plot: the library's own wheel
      const offsets = paneOffsetsRef.current;
      const idx = offsets.findIndex((o) => y >= o.top && y < o.top + o.height);
      if (idx < 0) return;
      const series =
        idx === 0 ? candleSeriesRef.current : chart.panes()[idx]?.getSeries()[0] ?? null;
      if (!series) return;
      const scale = series.priceScale();
      const range = scale.getVisibleRange();
      const focus = series.coordinateToPrice(y - offsets[idx].top);
      if (!range || focus === null) return;
      // Over the axis the wheel is ours alone: without this the library also
      // zooms the time axis under the same notch.
      e.preventDefault();
      e.stopPropagation();
      // Percentage and indexed-to-100 scales store their range in their own
      // units; only price and log scales are zoomed.
      const mode = scale.options().mode;
      if (mode !== PriceScaleMode.Normal && mode !== PriceScaleMode.Logarithmic) return;
      const log = mode === PriceScaleMode.Logarithmic;
      // Bound the span against the data, or a spinning wheel (dozens of
      // events a second) overshoots to a range where no candle is drawn.
      let dataRange: { from: number; to: number } | null = null;
      if (idx === 0) {
        const bars = candlesRef.current.slice(-300);
        if (bars.length > 1) {
          const hi = Math.max(...bars.map((c) => c.high));
          const lo = Math.min(...bars.map((c) => c.low));
          if (hi > lo) dataRange = { from: lo, to: hi };
        }
      }
      if (!dataRange) {
        const seen = wheelBaseRef.current.get(idx) ?? range;
        wheelBaseRef.current.set(idx, seen);
        dataRange = seen;
      }
      const next = zoomPriceRange(
        range,
        focus as number,
        wheelFactor(e.deltaY, e.deltaMode),
        dataRange.to - dataRange.from,
        log,
      );
      if (!next) return;
      // On a log scale `setVisibleRange` wants the library's internal log
      // values, not prices (see price-zoom.ts).
      scale.setVisibleRange(rangeForSetVisibleRange(next, log, dataRange));
      requestAnimationFrame(() => onZoomed());
    };
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
    // Registered once, as it was inside PriceChart: every input is a ref, and
    // `onZoomed` is the first render's closure, which reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

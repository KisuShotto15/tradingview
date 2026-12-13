"use client";

import { useEffect, type RefObject } from "react";
import type { IChartApi, IPriceLine, ISeriesApi, SeriesType } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import { visibleHighLow } from "@/lib/chart/high-low";
import { overlapsPlate, tagTopBeside } from "@/lib/chart/plate-order";
import { useChartStore } from "@/lib/store/chart-store";
import { useReplayStore } from "@/lib/replay/replay-store";

interface Refs {
  chartRef: RefObject<IChartApi | null>;
  candleSeriesRef: RefObject<ISeriesApi<"Candlestick"> | null>;
  candlesRef: RefObject<Candle[]>;
  hiTagRef: RefObject<HTMLDivElement | null>;
  loTagRef: RefObject<HTMLDivElement | null>;
}

/**
 * TradingView's "High and low price lines": dotted levels at the highest
 * high and lowest low of the bars on screen. Read from a frame loop that
 * rescans only when the view, the live bar or the scale moved, so a tick
 * that makes a new low moves the Low line in the same frame as the candle:
 * on the old 500ms interval the line lagged the price, stood above the
 * close for up to half a second and its label was stacked above the plate,
 * then jumped below it. The series can be replaced under us (chart type,
 * symbol), so the lines are recreated whenever it changes.
 *
 * A label that would land on the last-price plate is not left to the
 * library's stacking, which flips it from one side of the plate to the
 * other: its native label goes off and the same tag is drawn here, under the
 * plate for the Low and over it for the High (see `plate-order`). The
 * plate's height follows the countdown setting and the plate is not mounted
 * in replay, so both are read on every frame.
 *
 * `e2e/high-low-label.e2e.cjs` covers it.
 */
export function useHighLowLines(
  showHighLowLines: boolean,
  { chartRef, candleSeriesRef, candlesRef, hiTagRef, loTagRef }: Refs,
) {
  useEffect(() => {
    if (!showHighLowLines) return;
    let series: ISeriesApi<SeriesType> | null = null;
    let hi: IPriceLine | null = null;
    let lo: IPriceLine | null = null;
    let raf = 0;
    let key = "";

    const drop = () => {
      try {
        if (series && hi) series.removePriceLine(hi);
        if (series && lo) series.removePriceLine(lo);
      } catch {
        // The series was already removed with its chart.
      }
      hi = lo = null;
    };
    const line = (price: number, title: string) => ({
      price,
      title,
      color: "#787b86",
      lineWidth: 1 as const,
      lineStyle: 1, // LineStyle.Dotted
      axisLabelVisible: true,
      axisLabelColor: "#2a3550",
      axisLabelTextColor: "#d1d4dc",
    });
    /** Show or hide a line's axis label, touching the line only on a change. */
    const setLabel = (l: IPriceLine, visible: boolean) => {
      if (l.options().axisLabelVisible !== visible) l.applyOptions({ axisLabelVisible: visible });
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const chart = chartRef.current;
      const s = candleSeriesRef.current;
      if (!chart || !s) return;
      if (s !== series) {
        drop();
        series = s;
        key = "";
      }
      const candles = candlesRef.current;
      const last = candles[candles.length - 1];
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range || !last) {
        if (hi || lo) drop();
        key = "";
        return;
      }
      const closeY = s.priceToCoordinate(last.close);
      const st = useChartStore.getState();
      const plateLines = useReplayStore.getState().active ? 0 : st.showBarCountdown ? 3 : 2;
      const plotW = chart.timeScale().width();
      const paneH = chart.paneSize(0)?.height ?? 0;
      const k = `${range.from}|${range.to}|${candles.length}|${last.high}|${last.low}|${last.close}|${closeY}|${plateLines}|${plotW}|${paneH}`;
      if (k === key) return;
      key = k;
      const hl = visibleHighLow(candles, range.from, range.to);
      if (!hl) {
        drop();
        return;
      }
      if (!hi) hi = s.createPriceLine(line(hl.high, "High"));
      else if (hi.options().price !== hl.high) hi.applyOptions({ price: hl.high });
      if (!lo) lo = s.createPriceLine(line(hl.low, "Low"));
      else if (lo.options().price !== hl.low) lo.applyOptions({ price: hl.low });
      const under = (price: number) => {
        const y = s.priceToCoordinate(price);
        return y !== null && closeY !== null && overlapsPlate(y as number, closeY as number, plateLines, paneH);
      };
      const hiUnder = under(hl.high);
      const loUnder = under(hl.low);
      setLabel(hi, !hiUnder);
      setLabel(lo, !loUnder);
      const fmt = s.priceFormatter();
      showTag(hiTagRef.current, hiUnder, hl.high, "above", closeY as number, plateLines, paneH, plotW, fmt);
      showTag(loTagRef.current, loUnder, hl.low, "below", closeY as number, plateLines, paneH, plotW, fmt);
    };
    /** The tag drawn in place of a native label that would sit on the plate. */
    const showTag = (
      el: HTMLDivElement | null,
      on: boolean,
      price: number,
      side: "above" | "below",
      closeY: number,
      lines: number,
      paneH: number,
      plotW: number,
      fmt: { format(p: number): string },
    ) => {
      if (!el) return;
      if (!on) {
        if (el.style.display !== "none") el.style.display = "none";
        return;
      }
      const box = el.parentElement;
      const axisW = (box?.clientWidth ?? 0) - plotW;
      el.style.display = "flex";
      el.style.left = `${plotW}px`;
      el.style.width = `${Math.max(0, axisW)}px`;
      el.style.top = `${tagTopBeside(side, closeY, lines, paneH, box?.clientHeight ?? paneH)}px`;
      el.textContent = fmt.format(price);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      drop();
      for (const el of [hiTagRef.current, loTagRef.current]) if (el) el.style.display = "none";
    };
  }, [showHighLowLines, chartRef, candleSeriesRef, candlesRef, hiTagRef, loTagRef]);
}

"use client";

import { useEffect, type RefObject } from "react";
import type { IPriceLine, ISeriesApi, SeriesType } from "lightweight-charts";
import { resolveSource } from "@/lib/symbols/source";
import { fetchYahooExtended, hasExtendedHours } from "@/lib/providers/yahoo";
import { REST_QUOTE_MS } from "@/lib/data/quotes";
import { useReplayStore } from "@/lib/replay/replay-store";

const COLORS = { pre: "#e3a33a", post: "#5b8def" } as const;

/**
 * TradingView's pre/post-market price line on a stock chart. The bars stay
 * on the regular session, so the VWAP and every study read the same data as
 * before, but outside it a dashed line marks the last extended-hours trade:
 * through a whole pre-market the chart otherwise sat on yesterday's close
 * while QQQ was already 2% higher (2026-12-17). Polled at the watchlist's
 * rate, from the same CDN-cached request, and only while the tab is visible.
 * The series can be replaced under us (chart type), so the line is redrawn
 * on the series that is current at each poll.
 */
export function useExtendedHoursLine(
  symbol: string,
  candleSeriesRef: RefObject<ISeriesApi<"Candlestick"> | null>,
) {
  useEffect(() => {
    const src = resolveSource(symbol);
    if (src.kind !== "yahoo" || !hasExtendedHours(src.providerSymbol)) return;
    const providerSymbol = src.providerSymbol;
    let cancelled = false;
    let series: ISeriesApi<SeriesType> | null = null;
    let line: IPriceLine | null = null;

    const drop = () => {
      try {
        if (series && line) series.removePriceLine(line);
      } catch {
        // The series was already removed with its chart.
      }
      line = null;
      series = null;
    };

    let last: Awaited<ReturnType<typeof fetchYahooExtended>> = null;

    /** Draws `last` on the current series; cheap, so it also runs every second. */
    const paint = () => {
      const ext = last;
      const s = candleSeriesRef.current;
      const session = ext?.session;
      if (!ext || !s || useReplayStore.getState().active || (session !== "pre" && session !== "post")) {
        drop();
        return;
      }
      const opts = {
        price: ext.price,
        title: session === "pre" ? "Pre" : "Post",
        color: COLORS[session],
        lineWidth: 1 as const,
        lineStyle: 2, // LineStyle.Dashed
        axisLabelVisible: true,
      };
      if (s !== series) drop();
      if (line) {
        const cur = line.options();
        if (cur.price !== opts.price || cur.title !== opts.title) line.applyOptions(opts);
      } else {
        series = s;
        line = s.createPriceLine(opts);
      }
    };

    const poll = async () => {
      const ext = await fetchYahooExtended(providerSymbol).catch(() => null);
      if (cancelled) return;
      last = ext;
      paint();
    };
    // Picks the line up on a series created after the poll (first load, a
    // chart-type switch) and takes it off when replay starts.
    const repaint = setInterval(paint, 1000);

    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void poll(), REST_QUOTE_MS);
    };
    const stop = () => {
      if (timer !== null) { clearInterval(timer); timer = null; }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else { void poll(); start(); }
    };
    if (!document.hidden) { void poll(); start(); }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      stop();
      clearInterval(repaint);
      document.removeEventListener("visibilitychange", onVisibility);
      drop();
    };
  }, [symbol, candleSeriesRef]);
}

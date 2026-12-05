"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesType } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import type { VrvpStyle } from "@/lib/store/chart-store";
import { visibleSlice, volumeProfile, type VolumeProfile } from "@/lib/indicators/volume-profile";
import { withAlpha } from "@/lib/chart/volume-color";

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<SeriesType> | null;
  /** This chart's candles; ticks mutate the array in place. */
  candlesRef: MutableRefObject<Candle[]>;
  style: VrvpStyle;
  /** Candle palette borders, used when the style leaves a colour empty. */
  upFallback: string;
  downFallback: string;
  hidden: boolean;
}

/**
 * Visible Range Volume Profile, TradingView's VRVP: a horizontal histogram of
 * the volume traded at each price over the bars on screen, pinned to the
 * plot's edge, with the Point of Control as a full-width price line.
 *
 * Drawn on its own canvas and repainted from a frame loop that compares a
 * cheap signature (visible range, the scale's mapping, the live bar, the
 * size) rather than from React renders: a price-axis drag rescales the pane
 * with no event at all, and the profile has to follow it like the candles do.
 * The profile itself is only recomputed when the range or the data change.
 *
 * The POC is painted across the whole plot on the canvas, over the rows, and
 * carried to the axis by a native price line with its own line hidden: the
 * library then keeps that label clear of every other one, the plate included.
 */
export function VolumeProfileOverlay({ chart, series, candlesRef, style, upFallback, downFallback, hidden }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pocLineRef = useRef<IPriceLine | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!chart || !series || !canvas) return;

    let profile: VolumeProfile | null = null;
    let dataKey = "";
    let drawKey = "";
    let raf = 0;

    const pocOptions = {
      color: style.pocColor,
      lineWidth: style.pocWidth,
      lineStyle: LineStyle.Solid,
      // The line itself is painted on the canvas, above the rows; this one
      // only carries the axis label.
      lineVisible: false,
      axisLabelVisible: true,
      title: "",
    } as const;

    const setPoc = (price: number | null) => {
      if (price === null || hidden || !style.showPoc) {
        if (pocLineRef.current) {
          try {
            series.removePriceLine(pocLineRef.current);
          } catch {
            /* series already gone */
          }
          pocLineRef.current = null;
        }
        return;
      }
      if (!pocLineRef.current) pocLineRef.current = series.createPriceLine({ ...pocOptions, price });
      else if (pocLineRef.current.options().price !== price) pocLineRef.current.applyOptions({ price });
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const ts = chart.timeScale();
      const range = ts.getVisibleLogicalRange();
      const candles = candlesRef.current;
      const plotW = ts.width();
      const paneH = chart.paneSize(0)?.height ?? 0;
      if (!range || plotW <= 0 || paneH <= 0 || candles.length === 0) {
        if (dataKey !== "") {
          dataKey = "";
          drawKey = "";
          profile = null;
          canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
          setPoc(null);
        }
        return;
      }

      const last = candles[candles.length - 1];
      const from = Math.max(0, Math.ceil(range.from));
      const to = Math.min(candles.length - 1, Math.floor(range.to));
      const nextDataKey = `${from}|${to}|${candles.length}|${last.time}|${last.close}|${last.volume}|${style.rows}|${style.valueAreaPct}`;
      if (nextDataKey !== dataKey) {
        dataKey = nextDataKey;
        profile = volumeProfile(visibleSlice(candles, range.from, range.to), style.rows, style.valueAreaPct);
        setPoc(profile ? profile.pocPrice : null);
      }

      // The scale's mapping, probed at two prices: covers autoscale, a manual
      // drag of the axis and a switch to log.
      const probe = profile ? [profile.rows[0].lo, profile.rows[profile.rows.length - 1].hi] : [0, 0];
      const y0 = series.priceToCoordinate(probe[0]);
      const y1 = series.priceToCoordinate(probe[1]);
      const dpr = window.devicePixelRatio || 1;
      const nextDrawKey = `${dataKey}|${y0}|${y1}|${plotW}|${paneH}|${dpr}`;
      if (nextDrawKey === drawKey) return;
      drawKey = nextDrawKey;

      const w = Math.round(plotW * dpr);
      const h = Math.round(paneH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${plotW}px`;
        canvas.style.height = `${paneH}px`;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!profile || hidden || profile.maxTotal <= 0) return;
      ctx.scale(dpr, dpr);

      const up = style.upColor || upFallback;
      const down = style.downColor || downFallback;
      const fills = {
        upIn: withAlpha(up, style.vaOpacity),
        downIn: withAlpha(down, style.vaOpacity),
        upOut: withAlpha(up, style.outsideOpacity),
        downOut: withAlpha(down, style.outsideOpacity),
        totalIn: withAlpha(up, style.vaOpacity),
        totalOut: withAlpha(up, style.outsideOpacity),
      };
      const maxW = (plotW * Math.min(100, Math.max(1, style.widthPct))) / 100;
      const right = style.placement === "right";

      profile.rows.forEach((row, i) => {
        const yTop = series.priceToCoordinate(row.hi);
        const yBot = series.priceToCoordinate(row.lo);
        if (yTop === null || yBot === null) return;
        let top = Math.min(yTop, yBot);
        let height = Math.abs(yBot - yTop);
        if (top > paneH || top + height < 0) return;
        // A hairline between rows, as TradingView leaves, once they are tall
        // enough to spare it.
        if (height > 2.5) {
          top += 0.5;
          height -= 1;
        }
        height = Math.max(height, 0.75);
        const inVa = i >= profile!.vaLow && i <= profile!.vaHigh;
        const segs =
          style.volume === "total"
            ? [[row.up + row.down, inVa ? fills.totalIn : fills.totalOut] as const]
            : [
                [row.up, inVa ? fills.upIn : fills.upOut] as const,
                [row.down, inVa ? fills.downIn : fills.downOut] as const,
              ];
        let offset = 0;
        for (const [vol, fill] of segs) {
          const len = (vol / profile!.maxTotal) * maxW;
          if (len <= 0) continue;
          ctx.fillStyle = fill;
          ctx.fillRect(right ? plotW - offset - len : offset, top, len, height);
          offset += len;
        }
      });

      if (style.showPoc) {
        const y = series.priceToCoordinate(profile.pocPrice);
        if (y !== null && y >= 0 && y <= paneH) {
          ctx.fillStyle = style.pocColor;
          ctx.fillRect(0, Math.round(y) - style.pocWidth / 2, plotW, style.pocWidth);
        }
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      setPoc(null);
    };
  }, [chart, series, candlesRef, style, upFallback, downFallback, hidden]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="vrvp"
      className="pointer-events-none absolute left-0 top-0 z-[2]"
    />
  );
}

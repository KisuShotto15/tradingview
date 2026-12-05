"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, IPriceLine, ISeriesApi } from "lightweight-charts";
import { candlesRef } from "@/lib/chart/candles-ref";
import { formatCountdown, secondsToBarClose } from "@/lib/chart/countdown";
import { readableTextOn } from "@/lib/chart/contrast";
import { formatPrice } from "@/lib/format";
import { useChartStore } from "@/lib/store/chart-store";
import type { Timeframe } from "@/lib/binance/types";
import { PLATE_FIRST_H, PLATE_LINE_H, RESERVED_OFFSET_PX, plateHeight } from "@/lib/chart/plate-order";

/** Height of the plate's first line: exactly lightweight-charts' own axis
 *  label at the chart's 12px font (12 + 2 × 2.5 padding), because that label
 *  sits under it. Shared with the High/Low lines through `plate-order`. */
const FIRST_H = PLATE_FIRST_H;
/** Height of each further line (change, countdown). */
const LINE_H = PLATE_LINE_H;

/**
 * The plate is as tall as the lines it carries: price, change and — only when
 * the countdown is switched on in chart settings — the time to the bar's
 * close.
 */
function blockH(lines: number): number {
  return plateHeight(lines);
}

/** The reserved labels' price: a hair (`RESERVED_OFFSET_PX`) below the last close. */
function reservedPrice(series: ISeriesApi<"Candlestick">): number | null {
  const close = candlesRef.current[candlesRef.current.length - 1]?.close;
  if (close === undefined) return null;
  const y = series.priceToCoordinate(close);
  if (y === null) return null;
  const below = series.coordinateToPrice((y as number) + RESERVED_OFFSET_PX);
  return below === null ? null : (below as number);
}

/** Font size that fits `chars` characters across the axis, up to 12px. */
function fitFont(axisW: number, chars: number): number {
  return Math.max(8, Math.min(12, Math.floor((axisW - 6) / (chars * 0.62))));
}

/** Half the height of lightweight-charts' own crosshair price label. */
const CROSSHAIR_LABEL_HALF = 11;

/**
 * Where the plate's top edge lands: its first line centred on the price, the
 * way the native label under it is, and the rest hanging below — clamped
 * inside the pane, where the native label clamps too.
 */
function plateTop(y: number, paneHeight: number, lines: number): number {
  const h = blockH(lines);
  let top = y - FIRST_H / 2;
  if (top + h > paneHeight) top = paneHeight - h;
  if (top < 0) top = 0;
  return top;
}

/** The plate's centre, measured after clamping. */
function plateCentre(
  series: ISeriesApi<"Candlestick">,
  price: number,
  paneHeight: number,
  lines: number,
): number | null {
  const y = series.priceToCoordinate(price);
  if (y === null) return null;
  return plateTop(y as number, paneHeight, lines) + blockH(lines) / 2;
}

/** Transparent label options for the room reserved under the price. */
const RESERVED = {
  color: "rgba(0,0,0,0)",
  axisLabelColor: "rgba(0,0,0,0)",
  axisLabelTextColor: "rgba(0,0,0,0)",
  lineVisible: false,
  axisLabelVisible: true,
  title: "",
} as const;

interface Props {
  chart: IChartApi | null;
  candleSeries: ISeriesApi<"Candlestick"> | null;
  timeframe: Timeframe;
  /** Live last price — the block replaces the native axis label. */
  lastPrice: number | null;
  /** 24h-style change for the same tick, shown under the price. */
  lastPct: number | null;
  /** Full chart width; the price scale is whatever the time scale doesn't use. */
  containerWidth: number;
  mainPaneHeight: number;
  /** Bumped by PriceChart on every chart repaint, so the chip follows pans/zooms. */
  renderTick: number;
  /** Chart settings' bar-countdown toggle: adds the third line. */
  showCountdown: boolean;
}

/**
 * The last-price block on the price axis: price, change and the countdown to
 * the current bar's close, as one plate.
 *
 * It replaces lightweight-charts' own last-value label rather than sitting
 * under it — `PriceChart` turns that label off whenever this is mounted.
 * Two separate boxes in two different colours, one grey and one tinted, read
 * as two unrelated readouts stacked by accident; the venue convention, and
 * what this now matches, is a single plate in the candle's colour.
 *
 * It lives outside lightweight-charts (which has no API for annotating the
 * price scale) as an absolutely-positioned chip, so it needs the same two
 * measurements every other overlay here takes: `timeScale().width()` for where
 * the plot ends and the axis begins, and `priceToCoordinate` for the label's y.
 *
 * The 1s interval only runs while the countdown line is actually shown, so
 * nobody who turns it off in chart settings pays for it.
 */
export function BarCountdown({
  chart,
  candleSeries,
  timeframe,
  lastPrice,
  lastPct,
  containerWidth,
  mainPaneHeight,
  renderTick,
  showCountdown,
}: Props) {
  const chartColors = useChartStore((s) => s.chartColors);
  const [now, setNow] = useState(() => Date.now());
  // Price, change (when there is one) and the countdown (when it is on).
  const lines = 1 + (lastPct !== null ? 1 : 0) + (showCountdown ? 1 : 0);
  const BLOCK_H = blockH(lines);

  /*
   * The crosshair's price label, redrawn on top of the plate while the two
   * overlap.
   *
   * lightweight-charts draws its crosshair label on its canvas, and this plate
   * is HTML stacked above that canvas — so where they meet the plate wins and
   * the price under the cursor is hidden. Two earlier answers were both wrong.
   * The plate used to *dodge* a block height away from the crosshair, which
   * made the last price leave its price and jump around the scale. Then it
   * *unmounted* while covered, which made the last price vanish whenever the
   * cursor went near it — reported as "the label disappears when I hover it".
   *
   * TradingView keeps both: the last price stays put and the crosshair's label
   * is painted over it. So the plate never moves or hides, and while the
   * crosshair is over it this draws the crosshair's label itself, above the
   * plate, with the chart's own price formatter and crosshair colours. Only
   * while overlapping, so an ordinary crosshair move costs no render.
   */
  const [cross, setCross] = useState<{ y: number; text: string } | null>(null);
  /**
   * The inputs the handler needs to work out where the plate sits. Kept in a
   * ref and refreshed in an effect: the handler is registered once, and the
   * alternative — writing the computed position during render — is the thing
   * that makes a render depend on the previous one.
   */
  const placeRef = useRef<{ lastPrice: number | null; mainPaneHeight: number; lines: number }>({
    lastPrice,
    mainPaneHeight,
    lines,
  });
  /** The invisible labels holding the plate's extra lines' room on the axis. */
  const reservedRef = useRef<IPriceLine[]>([]);

  useEffect(() => {
    if (!showCountdown) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [showCountdown]);

  useEffect(() => {
    const close = candlesRef.current[candlesRef.current.length - 1]?.close ?? null;
    placeRef.current = { lastPrice: lastPrice === null ? null : close, mainPaneHeight, lines };
  });

  /*
   * Room on the axis for the plate's second and third lines.
   *
   * lightweight-charts stacks its axis labels so they never overlap, anchored
   * on the main series' own last-value label, which never moves and wins a
   * tie with any label at the same price. That label is kept on under the
   * plate's first line (see PriceChart), so the first line is safe; the lines
   * below it are HTML the library knows nothing about, and a drawing's label
   * or the Low tag just under the last price slid beneath them. So each extra
   * line gets a transparent price line a hair below the last price: in the
   * library's stacking they come straight after the anchor and are pushed down
   * one label height each, and every real label below is pushed past them.
   */
  useEffect(() => {
    const series = candleSeries;
    if (!series) return;
    const want = lastPrice === null ? 0 : lines - 1;
    const list = reservedRef.current;
    while (list.length > want) {
      const line = list.pop()!;
      try {
        series.removePriceLine(line);
      } catch {
        // Series already gone.
      }
    }
    if (want === 0) return;
    const price = reservedPrice(series);
    if (price === null) return;
    for (const line of list) {
      if (line.options().price !== price) line.applyOptions({ price });
    }
    while (list.length < want) list.push(series.createPriceLine({ ...RESERVED, price }));
  });

  /*
   * The reserved labels follow the close on every tick, not on this
   * component's renders, which are throttled. Left a render behind on a
   * falling price they sat *above* the new close, were stacked above the
   * plate instead of under it, and the label they were holding room for —
   * typically the Low, when the live bar is making the low — slid under the
   * plate until the next render, then jumped back out.
   */
  useEffect(() => {
    const series = candleSeries;
    if (!series) return;
    let raf = 0;
    let lastClose: number | undefined;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const list = reservedRef.current;
      if (list.length === 0) return;
      const close = candlesRef.current[candlesRef.current.length - 1]?.close;
      if (close === undefined || close === lastClose) return;
      const price = reservedPrice(series);
      if (price === null) return;
      lastClose = close;
      for (const line of list) {
        if (line.options().price !== price) line.applyOptions({ price });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [candleSeries]);

  useEffect(() => {
    const series = candleSeries;
    const list = reservedRef.current;
    return () => {
      for (const line of list.splice(0)) {
        try {
          series?.removePriceLine(line);
        } catch {
          // Series already gone.
        }
      }
    };
  }, [candleSeries]);

  useEffect(() => {
    if (!chart || !candleSeries) return;
    const handler = (param: { point?: { x: number; y: number } }) => {
      const { lastPrice: p, mainPaneHeight: h, lines: n } = placeRef.current;
      const centre = p === null ? null : plateCentre(candleSeries, p, h, n);
      const pt = param.point;
      const hit =
        !!pt &&
        pt.y >= 0 &&
        pt.y <= h &&
        centre !== null &&
        Math.abs(pt.y - centre) < blockH(n) / 2 + CROSSHAIR_LABEL_HALF;
      if (!hit || !pt) {
        setCross((prev) => (prev === null ? prev : null));
        return;
      }
      const price = candleSeries.coordinateToPrice(pt.y);
      if (price === null) {
        setCross(null);
        return;
      }
      const text = candleSeries.priceFormatter().format(price as number);
      setCross((prev) => (prev && prev.y === pt.y && prev.text === text ? prev : { y: pt.y, text }));
    };
    chart.subscribeCrosshairMove(handler);
    return () => chart.unsubscribeCrosshairMove(handler);
  }, [chart, candleSeries]);

  void renderTick;

  if (!chart || !candleSeries || lastPrice === null) return null;

  const last = candlesRef.current[candlesRef.current.length - 1];
  if (!last) return null;

  const plotW = chart.timeScale().width();
  const axisW = containerWidth - plotW;
  // No room for the chip (price scale hidden or chart not laid out yet).
  if (axisW < 24) return null;

  // Positioned on the series' own last close — where the native label under
  // it sits — rather than the separately throttled `lastPrice`, so the two
  // can never part.
  const price = last.close;
  const y = candleSeries.priceToCoordinate(price);
  if (y === null) return null;

  // Centred on the price, clamped so it never hangs off either edge of the
  // pane — at the extremes the plate slides rather than being cut.
  const top = plateTop(y as number, mainPaneHeight, lines);

  const remaining = showCountdown ? secondsToBarClose(last.time, timeframe, now) : 0;
  const up = last.close >= last.open;
  // Border, not body: bodies may be translucent (the default palette draws
  // them at 30%), and a see-through plate over the price axis is unreadable.
  // The border colour is the solid one of the pair.
  const bg = up ? chartColors.borderUp : chartColors.borderDown;
  const fg = readableTextOn(bg);

  const priceText = formatPrice(price);
  const pctText = lastPct === null ? null : `${lastPct >= 0 ? "+" : ""}${lastPct.toFixed(2)}%`;
  const countdownText = showCountdown ? formatCountdown(remaining) : "";
  const fontSize = fitFont(
    axisW,
    Math.max(priceText.length, pctText?.length ?? 0, countdownText.length),
  );

  const crossTop =
    cross === null
      ? 0
      : Math.min(Math.max(cross.y - CROSSHAIR_LABEL_HALF, 0), mainPaneHeight - 2 * CROSSHAIR_LABEL_HALF);

  return (
    <>
    <div
      className="pointer-events-none absolute z-10 flex flex-col items-stretch rounded-sm font-semibold tabular-nums leading-none"
      style={{
        // Inside the price scale, never over the plot: as wide as the axis,
        // with the text sized down to fit it rather than spilling out.
        left: plotW,
        top,
        width: axisW,
        height: BLOCK_H,
        fontSize,
        backgroundColor: bg,
        color: fg,
      }}
      title={
        showCountdown
          ? "Last price, change, and time left until the current bar closes"
          : "Last price and change"
      }
    >
      <span className="flex w-full items-center justify-center overflow-hidden" style={{ height: FIRST_H }}>
        {priceText}
      </span>
      {pctText !== null && (
        <span className="flex w-full items-center justify-center overflow-hidden opacity-80" style={{ height: LINE_H }}>
          {pctText}
        </span>
      )}
      {showCountdown && (
        <span className="flex w-full items-center justify-center overflow-hidden opacity-80" style={{ height: LINE_H }}>
          {countdownText}
        </span>
      )}
    </div>
    {cross && (
      <div
        className="pointer-events-none absolute z-20 flex items-center justify-center rounded-sm text-[11px] tabular-nums leading-none"
        style={{
          left: plotW,
          top: crossTop,
          width: axisW,
          height: 2 * CROSSHAIR_LABEL_HALF,
          backgroundColor: "var(--color-tv-panel)",
          color: "var(--color-tv-text)",
        }}
      >
        {cross.text}
      </div>
    )}
    </>
  );
}

"use client";

import { useEffect, useMemo, useRef } from "react";
import type { IChartApi, IPriceLine, ISeriesApi } from "lightweight-charts";
import { useAlertsStore, type PriceAlert } from "@/lib/store/alerts-store";
import { cleanSym } from "@/lib/binance/rest";
import { aimCrosshairAt } from "@/lib/chart/crosshair";

/** Height of the invisible strip that makes a line draggable. */
const GRAB_PX = 10;

/** The price a drag lands on, rounded to the series' tick. */
export function roundToTick(price: number, minMove: number): number {
  if (!(minMove > 0)) return price;
  const decimals = Math.max(0, -Math.floor(Math.log10(minMove)) + 1);
  return Number((Math.round(price / minMove) * minMove).toFixed(decimals));
}

/** Dashed, so an alert never reads as an order or a position. */
const LINE_STYLE_DASHED = 2;

/**
 * Draws the standalone price alerts for the charted symbol as native price
 * lines.
 *
 * Alerts attached to a drawing have always been visible — they *are* the
 * drawing. A standalone one had no mark at all: creating it from the "+" on
 * the price axis put a row in the alerts list and left the chart unchanged,
 * so the level you had just picked was nowhere to be seen on the chart you
 * picked it from.
 *
 * Native price lines rather than an SVG overlay: they span the pane, carry
 * their own label on the price scale, and lightweight-charts keeps them
 * placed through every pan, zoom and rescale with no geometry to maintain
 * here. Same approach as the order lines.
 *
 * Only `price` alerts get a line. An RSI or MACD alert's level lives in its
 * own pane on a different scale, and drawing it over the candles would put it
 * at a meaningless height.
 *
 * A native line cannot be grabbed, so each one carries an invisible strip
 * across the plot (`alert-grab`) that drags it, as TradingView's alert lines
 * drag: the line follows the pointer live and the alert takes the new price
 * on release, instead of being deleted and created again. The strips are
 * placed from a frame loop, since a pan or a price-axis drag moves the line
 * with no React render.
 */
export function AlertPriceLines({
  chart,
  candleSeries,
  symbol,
  color,
}: {
  chart: IChartApi | null;
  candleSeries: ISeriesApi<"Candlestick"> | null;
  symbol: string;
  color: string;
}) {
  const alerts = useAlertsStore((s) => s.alerts);
  const linesRef = useRef<Map<string, IPriceLine>>(new Map());
  const grabRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  /** The alert being dragged and the price it is at, while a drag runs. */
  const dragRef = useRef<{ id: string; price: number } | null>(null);

  const want = useMemo(
    () =>
      alerts.filter(
        (a) =>
          a.enabled &&
          (a.source ?? "price") === "price" &&
          Number.isFinite(a.value) &&
          a.value > 0 &&
          // Match on the bare exchange symbol: the same market can be charted
          // as SOLUSDT.P or BYBIT:SOLUSDT.P, and an alert set from one belongs
          // on the other.
          cleanSym(a.symbol) === cleanSym(symbol),
      ),
    [alerts, symbol],
  );

  useEffect(() => {
    if (!candleSeries) return;
    const map = linesRef.current;

    const seen = new Set<string>();
    for (const a of want) {
      seen.add(a.id);
      const existing = map.get(a.id);
      if (existing) {
        const drag = dragRef.current;
        existing.applyOptions({ price: drag?.id === a.id ? drag.price : a.value, color });
      } else {
        map.set(
          a.id,
          candleSeries.createPriceLine({
            price: a.value,
            color,
            lineWidth: 1,
            lineStyle: LINE_STYLE_DASHED,
            axisLabelVisible: true,
            lineVisible: true,
            title: "🔔",
          }),
        );
      }
    }

    for (const [id, line] of map) {
      if (!seen.has(id)) {
        try {
          candleSeries.removePriceLine(line);
        } catch {
          // The series can already be gone when the symbol changed under us.
        }
        map.delete(id);
      }
    }
  }, [candleSeries, want, color]);

  // Keep each grab strip on its line through pans, zooms and rescales.
  useEffect(() => {
    if (!chart || !candleSeries) return;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const plotW = chart.timeScale().width();
      const paneH = chart.paneSize(0)?.height ?? 0;
      for (const [id, el] of grabRefs.current) {
        const line = linesRef.current.get(id);
        const y = line ? candleSeries.priceToCoordinate(line.options().price) : null;
        if (y === null || y < 0 || y > paneH) {
          if (el.style.display !== "none") el.style.display = "none";
          continue;
        }
        el.style.display = "block";
        el.style.top = `${Math.round(y - GRAB_PX / 2)}px`;
        el.style.width = `${plotW}px`;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [chart, candleSeries]);

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>, alert: PriceAlert) => {
    if (!candleSeries || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const box = el.parentElement?.getBoundingClientRect();
    const minMove = (candleSeries.options().priceFormat as { minMove?: number }).minMove ?? 0;
    dragRef.current = { id: alert.id, price: alert.value };
    const move = (ev: PointerEvent) => {
      if (!box) return;
      const p = candleSeries.coordinateToPrice(ev.clientY - box.top);
      if (p === null || !(p > 0)) return;
      const price = roundToTick(p, minMove);
      dragRef.current = { id: alert.id, price };
      linesRef.current.get(alert.id)?.applyOptions({ price });
      aimCrosshairAt(ev.clientX, ev.clientY);
    };
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      try {
        el.releasePointerCapture(ev.pointerId);
      } catch {
        // Already released.
      }
      const d = dragRef.current;
      dragRef.current = null;
      if (ev.type === "pointerup" && d && d.price !== alert.value) {
        useAlertsStore.getState().updateAlert(alert.id, { value: d.price });
      } else {
        linesRef.current.get(alert.id)?.applyOptions({ price: alert.value });
      }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  // Drop every line when the series itself goes away, or they leak onto the
  // next chart built in its place.
  useEffect(() => {
    const map = linesRef.current;
    return () => {
      if (!candleSeries) return;
      for (const line of map.values()) {
        try {
          candleSeries.removePriceLine(line);
        } catch {
          // Series already disposed.
        }
      }
      map.clear();
    };
  }, [candleSeries]);

  return (
    <>
      {want.map((a) => (
        <div
          key={a.id}
          ref={(el) => {
            if (el) grabRefs.current.set(a.id, el);
            else grabRefs.current.delete(a.id);
          }}
          data-testid="alert-grab"
          data-alert-id={a.id}
          title="Drag to move the alert"
          onPointerDown={(e) => beginDrag(e, a)}
          className="absolute left-0 z-10"
          style={{ display: "none", height: GRAB_PX, cursor: "ns-resize", touchAction: "none" }}
        />
      ))}
    </>
  );
}

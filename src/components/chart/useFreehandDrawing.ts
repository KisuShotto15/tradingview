"use client";

import { useEffect, type RefObject } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import type { Drawing } from "@/lib/drawings/types";
import { generateId } from "@/lib/drawings/types";
import { useChartStore } from "@/lib/store/chart-store";
import { xToTime, timeframeToSeconds } from "@/lib/chart/coords";
import { chaikin, ptsToD } from "@/lib/chart/freehand";

interface Refs {
  containerRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
  candleSeriesRef: RefObject<ISeriesApi<"Candlestick"> | null>;
  candlesRef: RefObject<Candle[]>;
  drawingsApiRef: RefObject<{ add: (d: Drawing) => unknown }>;
  symbolRef: RefObject<string>;
}

/**
 * Brush / Highlighter: freehand drawing via pointer capture, while one of the
 * two tools is armed. The stroke is previewed as raw pixels and only turned
 * into times and prices on release.
 */
export function useFreehandDrawing(
  tool: string,
  { containerRef, chartRef, candleSeriesRef, candlesRef, drawingsApiRef, symbolRef }: Refs,
) {
  useEffect(() => {
    if (tool !== "brush" && tool !== "highlighter") return;
    const container = containerRef.current;
    if (!container) return;

    const isHighlighter = tool === "highlighter";
    let active = false;
    // Raw pixel positions (relative to container) — no time conversion yet
    const rawPx: { x: number; y: number }[] = [];
    let lastX = 0;
    let lastY = 0;

    // Live preview path element injected above the drawings SVG
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:15;overflow:visible");
    const pathEl = document.createElementNS(ns, "path");
    pathEl.setAttribute("fill", "none");
    // Drawn in the style the stroke will land with (the tool's last style).
    const brushStyle = useChartStore.getState().toolDefaults[tool] ?? {};
    pathEl.setAttribute("stroke", brushStyle.color ?? (isHighlighter ? "#ffeb3b" : "#ffffff"));
    pathEl.setAttribute("stroke-width", String(brushStyle.lineWidth ?? (isHighlighter ? 14 : 2)));
    pathEl.setAttribute("stroke-linecap", "round");
    pathEl.setAttribute("stroke-linejoin", "round");
    pathEl.setAttribute("opacity", isHighlighter ? "0.35" : "1");
    svg.appendChild(pathEl);
    container.parentElement?.appendChild(svg);

    function updatePreview() {
      const smoothed = rawPx.length >= 3 ? chaikin(rawPx, 2) : rawPx;
      pathEl.setAttribute("d", ptsToD(smoothed));
    }

    function onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      active = true;
      rawPx.length = 0;
      const rect = container!.getBoundingClientRect();
      lastX = e.clientX - rect.left;
      lastY = e.clientY - rect.top;
      rawPx.push({ x: lastX, y: lastY });
      (container as HTMLElement).setPointerCapture(e.pointerId);
    }

    function onPointerMove(e: PointerEvent) {
      if (!active) return;
      e.preventDefault();
      const rect = container!.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const dx = x - lastX, dy = y - lastY;
      if (dx * dx + dy * dy < 1) return;
      lastX = x; lastY = y;
      rawPx.push({ x, y });
      updatePreview();
    }

    function onPointerUp(e: PointerEvent) {
      if (!active) return;
      active = false;
      e.preventDefault();
      pathEl.setAttribute("d", "");
      if (rawPx.length < 2 || !chartRef.current || !candleSeriesRef.current) return;

      // Apply full Chaikin smoothing on the raw pixel cloud
      const smoothed = rawPx.length >= 3 ? chaikin(rawPx, 3) : rawPx;

      // Convert smoothed pixels → {time, price, logical} — logical for lossless render
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      const points: { time: number; price: number }[] = [];
      const logicals: number[] = [];

      // Compute the pixels-per-bar ratio from two known integer bar positions.
      // This avoids using containerWidth (which includes the price scale and would
      // produce a systematic left-shift because chartAreaWidth < containerWidth).
      const visibleRange = chartRef.current!.timeScale().getVisibleLogicalRange();
      const refLog = Math.round((visibleRange?.from ?? 0) + (visibleRange ? (visibleRange.to - visibleRange.from) / 2 : 0));
      const refX0 = chartRef.current!.timeScale().logicalToCoordinate(refLog as never) as number;
      const refX1 = chartRef.current!.timeScale().logicalToCoordinate((refLog + 1) as never) as number;
      const pxPerBar = (refX1 ?? refX0 + 8) - (refX0 ?? 0);

      for (const { x, y } of smoothed) {
        const price = candleSeriesRef.current!.coordinateToPrice(y);
        if (price === null) continue;
        const time = xToTime(chartRef.current!, x, candlesRef.current, intervalSec);
        if (time === null) continue;
        points.push({ time, price: price as number });
        // Float logical computed from actual bar spacing — no containerWidth dependency
        const logical = refLog + (x - (refX0 ?? 0)) / pxPerBar;
        logicals.push(logical);
      }

      if (points.length >= 2) {
        void drawingsApiRef.current.add({
          id: generateId(),
          kind: tool as "brush" | "highlighter",
          symbol: symbolRef.current,
          points,
          logicals,
          color: isHighlighter ? "#ffeb3b" : "#ffffff",
          lineWidth: isHighlighter ? 14 : 2,
          // The last style used, like every other tool.
          ...(useChartStore.getState().toolDefaults[tool] ?? {}),
        });
      }
    }

    container.addEventListener("pointerdown", onPointerDown, { capture: true });
    container.addEventListener("pointermove", onPointerMove, { capture: true });
    container.addEventListener("pointerup", onPointerUp, { capture: true });

    return () => {
      container.removeEventListener("pointerdown", onPointerDown, { capture: true });
      container.removeEventListener("pointermove", onPointerMove, { capture: true });
      container.removeEventListener("pointerup", onPointerUp, { capture: true });
      svg.remove();
    };
    // The refs are stable; only the tool decides whether this is armed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);
}

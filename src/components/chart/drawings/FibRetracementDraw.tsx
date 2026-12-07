"use client";

import { useRef } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Drawing, FibRetracementDrawing, Point } from "@/lib/drawings/types";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { DrawHandle } from "./DrawHandle";
import { useDragPoint } from "./use-drag-point";
import { useDragShape } from "./use-drag-shape";
import { useDrawings } from "@/lib/supabase/use-drawings";
import { formatPrice } from "@/lib/format";
import { translateDrawing } from "@/lib/drawings/translate";
import { fibLabel, fibLevelColor, fibPrice } from "@/lib/drawings/fib";
import { useChartStore } from "@/lib/store/chart-store";

interface Props {
  drawing: FibRetracementDrawing;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<"Candlestick"> | null;
  container: HTMLElement | null;
}

const DASH: Record<0 | 1 | 2, string | undefined> = { 0: undefined, 1: "6,4", 2: "2,3" };

export function FibRetracementDraw({
  drawing,
  ax,
  ay,
  bx,
  by,
  selected,
  onSelect,
  onEdit,
  chart,
  candleSeries,
  container,
}: Props) {
  const { updateLive, commit } = useDrawings();
  const snapshotRef = useRef<FibRetracementDrawing | null>(null);

  function snap() {
    const current = useDrawingsStore.getState().drawings.find((d) => d.id === drawing.id);
    if (current && current.kind === "fib-retracement") snapshotRef.current = current;
  }
  function commitEnd() {
    if (snapshotRef.current) void commit(drawing.id, snapshotRef.current);
  }

  const dragA = useDragPoint(chart, candleSeries, container, {
    onStart: snap,
    onMove: (pt: Point) => updateLive(drawing.id, { a: pt } as Partial<FibRetracementDrawing>),
    onEnd: commitEnd,
  });
  const dragB = useDragPoint(chart, candleSeries, container, {
    onStart: snap,
    onMove: (pt: Point) => updateLive(drawing.id, { b: pt } as Partial<FibRetracementDrawing>),
    onEnd: commitEnd,
  });
  const dragShape = useDragShape<FibRetracementDrawing>(
    chart,
    candleSeries,
    container,
    (orig, dt, dp) => translateDrawing(orig as Drawing, dt, dp) as Partial<FibRetracementDrawing>,
    () => {
      const current = useDrawingsStore.getState().drawings.find((d) => d.id === drawing.id);
      return current && current.kind === "fib-retracement" ? current : null;
    },
    { onStart: snap, onMove: (patch) => updateLive(drawing.id, patch), onEnd: commitEnd },
  );

  const left = Math.min(ax, bx);
  const right = Math.max(ax, bx);
  // TradingView's orientation: 1 at the first point, 0 at the second, and on
  // a log chart the levels are spaced in log price (`fibPrice`).
  const logChart = useChartStore((s) => s.logScale && s.mainPriceScaleMode === "normal");

  return (
    <g>
      {/* Background rectangle: a drag target only once the fib is selected.
          Unselected, the empty space between its levels belongs to the chart,
          as in TradingView: a click there pans or deselects instead of
          grabbing the fib (a large fib on a weekly chart used to cover most of
          the pane and swallow every click). It is picked by its lines below. */}
      {selected && (
        <rect
          x={left}
          y={Math.min(ay, by)}
          width={right - left}
          height={Math.abs(by - ay)}
          fill="transparent"
          className="drawing-hit"
          style={{ pointerEvents: "all", cursor: "move" }}
          onPointerDown={(e) => dragShape(e)}
          onDoubleClick={(e) => { e.stopPropagation(); onEdit(); }}
        />
      )}
      {!selected &&
        drawing.levels.map((level) => {
          const y = candleSeries?.priceToCoordinate(
            fibPrice(drawing.a.price, drawing.b.price, level, logChart),
          );
          if (y === null || y === undefined) return null;
          return (
            <line
              key={`hit-${level}`}
              x1={left}
              x2={right}
              y1={y}
              y2={y}
              stroke="transparent"
              strokeWidth={10}
              className="drawing-hit chart-hit-line"
              style={{ pointerEvents: "stroke", cursor: "pointer" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              onDoubleClick={(e) => { e.stopPropagation(); onEdit(); }}
            />
          );
        })}
      {drawing.levels.map((level) => {
        const price = fibPrice(drawing.a.price, drawing.b.price, level, logChart);
        const y = candleSeries?.priceToCoordinate(price) ?? null;
        if (y === null) return null;
        const color = fibLevelColor(level, drawing.levelColors);
        const ends = level === 0 || level === 1;
        // With a line style set (the dialog always sets one) every level takes
        // it, as TradingView's "Levels line" does; unset keeps the old look of
        // solid ends and dashed inner levels.
        const dash =
          drawing.lineStyle === undefined
            ? ends ? undefined : "3,3"
            : DASH[drawing.lineStyle];
        const onRight = drawing.labelSide === "right";
        const text = fibLabel(level, formatPrice(price), {
          asPercent: drawing.levelsAsPercent,
          showPrice: drawing.showPrices,
        });
        return (
          <g key={level}>
            <line
              x1={left}
              x2={right}
              y1={y}
              y2={y}
              stroke={color}
              strokeWidth={drawing.lineWidth ?? 1}
              strokeDasharray={dash}
              opacity={selected ? 1 : 0.85}
              style={{ pointerEvents: "none" }}
            />
            <text
              x={onRight ? right + 6 : left + 4}
              y={onRight ? y : y - 3}
              dominantBaseline={onRight ? "central" : undefined}
              fill={color}
              fontSize={onRight ? 12 : 10}
              fontFamily="var(--font-mono), monospace"
              data-fib-level={level}
              style={{ pointerEvents: "none" }}
            >
              {text}
            </text>
          </g>
        );
      })}
      {selected && (
        <>
          <DrawHandle x={ax} y={ay} color="#2962ff" selected onPointerDown={dragA} />
          <DrawHandle x={bx} y={by} color="#2962ff" selected onPointerDown={dragB} />
        </>
      )}
    </g>
  );
}

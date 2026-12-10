"use client";

import { useRef, useState } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type {
  LongPositionDrawing,
  ShortPositionDrawing,
  Drawing,
} from "@/lib/drawings/types";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { DrawHandle } from "./DrawHandle";
import { useDragShape } from "./use-drag-shape";
import { beginPointerDrag } from "./pointer-drag";
import { magnetFor, magnetRadius, magnetSnapDragging } from "@/lib/chart/magnet";
import { useDrawings } from "@/lib/supabase/use-drawings";
import { formatPrice } from "@/lib/format";
import { xToTime, timeToX, timeframeToSeconds } from "@/lib/chart/coords";
import { positionOutcome } from "@/lib/drawings/position-outcome";
import { useChartStore } from "@/lib/store/chart-store";
import { candlesRef as globalCandlesRef } from "@/lib/chart/candles-ref";

type PositionDrawing = LongPositionDrawing | ShortPositionDrawing;

interface Props {
  drawing: PositionDrawing;
  xA: number;
  xB: number;
  yEntry: number;
  yStop: number;
  yTarget: number;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  chart: IChartApi | null;
  candleSeries: ISeriesApi<"Candlestick"> | null;
  container: HTMLElement | null;
}

/** Pill shown outside the zone (above or below). */
function OuterPill({
  cx, y, text, color, textColor, above,
}: {
  cx: number; y: number; text: string; color: string; textColor: string; above: boolean;
}) {
  const charW = 6.8;
  const padX = 10;
  const h = 19;
  const w = Math.max(text.length * charW + padX * 2, 60);
  const pillY = above ? y - h - 5 : y + 5;
  return (
    <g style={{ pointerEvents: "none" }}>
      <rect
        x={cx - w / 2} y={pillY}
        width={w} height={h}
        fill={color} rx={6}
        opacity={0.92}
      />
      <text
        x={cx} y={pillY + h / 2 + 4}
        textAnchor="middle"
        fill={textColor} fontSize={11} fontWeight="700"
        fontFamily="var(--font-mono), monospace"
      >
        {text}
      </text>
    </g>
  );
}

export function PositionDraw({
  drawing,
  xA,
  xB,
  yEntry,
  yStop,
  yTarget,
  selected,
  onSelect,
  onEdit,
  chart,
  candleSeries,
  container,
}: Props) {
  const isLong = drawing.kind === "long";

  const profitColor = drawing.targetColor ?? "#26a69a";
  const lossColor = drawing.stopColor ?? "#ef5350";
  const profitFill = `${profitColor}20`;
  const lossFill = `${lossColor}20`;
  const entryColor = drawing.color ?? "#d1d4dc";

  const [hovered, setHovered] = useState(false);

  const { updateLive, commit } = useDrawings();
  const snapshotRef = useRef<PositionDrawing | null>(null);

  function snap() {
    const current = useDrawingsStore.getState().drawings.find((d) => d.id === drawing.id);
    if (current && (current.kind === "long" || current.kind === "short")) {
      snapshotRef.current = current;
    }
  }
  function commitEnd() {
    if (snapshotRef.current) void commit(drawing.id, snapshotRef.current);
  }

  /**
   * Left-edge handles. All three re-price their level vertically; only the
   * middle one (entry) also drags the left edge, so the box is resized from a
   * single grip while the stop/target handles stay purely vertical.
   *
   * These four handles were the last drag in the app still listening for
   * `mousemove`/`mouseup` on the document, which a touch screen never sends:
   * the long and short position tools could be placed and moved as a whole,
   * but their entry, stop, target and right edge could not be adjusted at all
   * on a phone — the one thing those tools exist for. Everything else moved
   * to pointer events; this is the same change, so a finger, a mouse and a pen
   * all take the same path. `beginPointerDrag` also brings the capture and the
   * slop threshold the hand-rolled version lacked.
   */
  /**
   * On a touch screen a press on a drawing that is not selected only selects
   * it. The box is large, so a finger panning the chart lands on it all the
   * time, and dragging on the same press moved the drawing instead of the
   * chart. A mouse keeps TradingView's desktop behaviour of grab-and-drag in
   * one press.
   */
  function selectOnlyOnTouch(e: React.PointerEvent): boolean {
    if (selected || e.pointerType === "mouse") return false;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    return true;
  }

  function makeYDrag(field: "entry" | "stop" | "target") {
    const resizesWidth = field === "entry";
    return (e: React.PointerEvent) => {
      if (!candleSeries || !container) return;
      if (resizesWidth && !chart) return;
      if (drawing.locked) return;
      if (selectOnlyOnTouch(e)) return;
      e.preventDefault();
      e.stopPropagation();
      // Select on grab, not just on release — otherwise resizing straight
      // from a hover (without a separate prior click) never shows the
      // selected-only UI (R:R, inner stats) during the whole drag.
      onSelect();
      // eslint-disable-next-line react-hooks/refs -- built during render, but the ref is only read when the handler runs
      snap();
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      document.body.style.cursor = resizesWidth ? "move" : "ns-resize";
      beginPointerDrag(e, {
        onMove(ev) {
          const rect = container!.getBoundingClientRect();
          const y = ev.clientY - rect.top;
          const patch: Record<string, number> = {};
          const p = candleSeries!.coordinateToPrice(y);
          const t = chart
            ? xToTime(chart, ev.clientX - rect.left, globalCandlesRef.current, intervalSec)
            : null;
          if (p !== null) {
            let price = p as number;
            // Magnet: a stop dropped with the magnet on lands on the wick it
            // was aimed at rather than a pixel beside it — but with the
            // releasing strong magnet, not `hold`. These handles move only
            // vertically, so the finger never leaves the column of the bar it
            // started on: `hold` pinned the level to that one bar's four
            // prices, a stop could not be pulled past its low, and the
            // crosshair (which a drag aims with the release) drew its dashed
            // line at the finger while the stop sat on the candle.
            const magnet = magnetFor(ev, { release: true });
            if (t !== null && magnet.on) {
              const snapped = magnetSnapDragging(
                price,
                t,
                globalCandlesRef.current,
                magnetRadius(candleSeries!, y),
                magnet.strength,
              );
              if (snapped !== null) price = snapped;
            }
            patch[field] = price;
          }
          if (resizesWidth && t !== null) patch.timeA = t;
          if (Object.keys(patch).length > 0) {
            updateLive(drawing.id, patch as Partial<Drawing>);
          }
        },
        onEnd(moved) {
          // eslint-disable-next-line react-hooks/refs -- built during render, but the ref is only read when the handler runs
          if (moved) commitEnd();
        },
      });
    };
  }

  function onRightHandleDrag(e: React.PointerEvent) {
    if (!chart || !container) return;
    if (drawing.locked) return;
    if (selectOnlyOnTouch(e)) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    snap();
    const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
    // eslint-disable-next-line react-hooks/immutability -- runs in a pointer handler, not during render
    document.body.style.cursor = "ew-resize";
    beginPointerDrag(e, {
      onMove(ev) {
        const rect = container!.getBoundingClientRect();
        const t = xToTime(chart!, ev.clientX - rect.left, globalCandlesRef.current, intervalSec);
        if (t === null) return;
        updateLive(drawing.id, { timeB: t } as Partial<Drawing>);
      },
      onEnd(moved) {
        if (moved) commitEnd();
      },
    });
  }

  const dragShape = useDragShape<PositionDrawing>(
    chart,
    candleSeries,
    container,
    (orig, dt, dp) => ({
      entry: orig.entry + dp,
      stop: orig.stop + dp,
      target: orig.target + dp,
      timeA: orig.timeA + dt,
      timeB: orig.timeB + dt,
    }),
    () => {
      const c = useDrawingsStore.getState().drawings.find((d) => d.id === drawing.id);
      return c && (c.kind === "long" || c.kind === "short")
        ? (c as PositionDrawing)
        : null;
    },
    {
      onStart: snap,
      onMove: (patch) => updateLive(drawing.id, patch as Partial<Drawing>),
      onEnd: commitEnd,
    },
  );

  // How the trade has played out over the bars under the box (TradingView's
  // shading and dashed line). Re-read on every render, which follows the
  // chart's own re-renders, so it moves with the live bar.
  const timeframe = useChartStore((s) => s.timeframe);
  let progress: { band: [number, number]; color: string; x1: number; x2: number; y2: number } | null = null;
  if (chart && candleSeries) {
    const candles = globalCandlesRef.current;
    const out = positionOutcome(drawing, candles);
    const sec = timeframeToSeconds(timeframe);
    const x1 = out ? timeToX(chart, out.fillTime, candles, sec) : null;
    const x2 = out ? timeToX(chart, out.exitTime, candles, sec) : null;
    const y2 = out ? candleSeries.priceToCoordinate(out.exitPrice) : null;
    if (out && x1 !== null && x2 !== null && y2 !== null) {
      const winning = isLong ? out.exitPrice >= drawing.entry : out.exitPrice <= drawing.entry;
      progress = {
        band: [Math.min(yEntry, y2), Math.max(yEntry, y2)],
        color: winning ? profitColor : lossColor,
        x1,
        x2,
        y2,
      };
    }
  }

  // Handles are grabbable exactly when they are visible — see the group below.
  const handlesLive = hovered || selected;

  const left = Math.min(xA, xB);
  const right = Math.max(xA, xB);
  const zoneWidth = right - left;

  const profitY1 = Math.min(yEntry, yTarget);
  const profitY2 = Math.max(yEntry, yTarget);
  const lossY1 = Math.min(yEntry, yStop);
  const lossY2 = Math.max(yEntry, yStop);

  const risk = Math.abs(drawing.entry - drawing.stop);
  const reward = Math.abs(drawing.target - drawing.entry);
  const rr = risk === 0 ? 0 : reward / risk;
  const pctProfit = drawing.entry === 0 ? 0 : (reward / Math.abs(drawing.entry)) * 100;
  const pctLoss = drawing.entry === 0 ? 0 : (risk / Math.abs(drawing.entry)) * 100;

  // 1R/2R/3R… guide lines inside the profit zone — R is the risk distance
  // (entry to stop), so these mark whole risk-multiples of reward, letting
  // you see at a glance when price reaches 1R to consider taking partials.
  // Stops strictly before the target's own multiple so it doesn't double up
  // with the target line when the target sits exactly on a whole R.
  const rLevels: { n: number; y: number }[] = [];
  if (candleSeries && risk > 0) {
    const maxN = Math.min(Math.floor(rr - 1e-9), 10);
    for (let n = 1; n <= maxN; n++) {
      const price = drawing.entry + (isLong ? 1 : -1) * risk * n;
      const y = candleSeries.priceToCoordinate(price);
      if (y !== null) rLevels.push({ n, y: y as number });
    }
  }

  // Pill labels
  const targetPillText = `${formatPrice(drawing.target)}  ${isLong ? "+" : "-"}${pctProfit.toFixed(2)}%`;
  const stopPillText = `${formatPrice(drawing.stop)}  ${isLong ? "-" : "+"}${pctLoss.toFixed(2)}%`;

  // Zone centers for inner text
  const profitCenterY = (profitY1 + profitY2) / 2;
  const lossCenterY = (lossY1 + lossY2) / 2;
  const textX = left + zoneWidth / 2;
  const profitZoneH = profitY2 - profitY1;
  const lossZoneH = lossY2 - lossY1;

  // Which is top / bottom
  const topY = Math.min(profitY1, lossY1);
  const bottomY = Math.max(profitY2, lossY2);
  const topPillColor = isLong ? profitColor : lossColor;
  const topPillText = isLong ? targetPillText : stopPillText;
  const bottomPillColor = isLong ? lossColor : profitColor;
  const bottomPillText = isLong ? stopPillText : targetPillText;

  // Bounding hover rect
  const handleR = 8;
  const pillH = 23;
  const boundTop = topY - pillH - handleR;
  const boundBottom = bottomY + pillH + handleR;
  const boundLeft = left - handleR;

  function onZoneMouseDown(e: React.PointerEvent) {
    if (selectOnlyOnTouch(e)) return;
    e.stopPropagation();
    onSelect();
    // With a mouse, drag immediately — no need to click twice.
    dragShape(e);
  }

  return (
    <g
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Bounding rect — hover + drag target for the whole drawing */}
      <rect
        x={boundLeft} y={boundTop}
        width={zoneWidth + handleR * 2} height={boundBottom - boundTop}
        fill="transparent"
        className="drawing-hit"
        style={{ pointerEvents: "all", cursor: selected ? "move" : "pointer" }}
        onPointerDown={onZoneMouseDown}
        onDoubleClick={(e) => { e.stopPropagation(); onEdit(); }}
      />

      {/* Colored zones */}
      <rect x={left} y={profitY1} width={zoneWidth} height={profitZoneH} fill={profitFill} style={{ pointerEvents: "none" }} />
      <rect x={left} y={lossY1} width={zoneWidth} height={lossZoneH} fill={lossFill} style={{ pointerEvents: "none" }} />

      {/* The stretch the trade has covered, from the entry to the current
          price (or to the level that closed it), shaded over the zone. */}
      {progress && (
        <rect
          x={left} y={progress.band[0]}
          width={zoneWidth} height={progress.band[1] - progress.band[0]}
          fill={`${progress.color}30`}
          data-position-progress=""
          style={{ pointerEvents: "none" }}
        />
      )}

      {/* 1R/2R/3R… guide lines */}
      {rLevels.map(({ n, y }) => (
        <g key={`r${n}`} style={{ pointerEvents: "none" }}>
          <line
            x1={left} x2={right} y1={y} y2={y}
            stroke={profitColor} strokeWidth={1} strokeDasharray="2,3" opacity={0.5}
          />
          <text
            x={left + 4} y={y - 3}
            fill={profitColor} fontSize={9} opacity={0.65}
            fontFamily="var(--font-mono), monospace"
          >
            {n}R
          </text>
        </g>
      ))}

      {/* Entry line */}
      <line
        x1={left} x2={right} y1={yEntry} y2={yEntry}
        stroke={entryColor} strokeWidth={drawing.lineWidth ?? 1.5}
        style={{ pointerEvents: "none" }}
      />

      {/* From the fill to the current bar's close, or to where the stop or
          target was touched. */}
      {progress && (
        <line
          x1={progress.x1} y1={yEntry} x2={progress.x2} y2={progress.y2}
          stroke={entryColor} strokeWidth={1} strokeDasharray="4,3"
          data-position-path=""
          style={{ pointerEvents: "none" }}
        />
      )}

      {/*
        Outer pills — above the top zone, below the bottom one.

        Shown on hover or selection, and permanently when the drawing's own
        "Show labels" setting is on. That setting existed in the settings
        dialog and was written to the drawing, but nothing ever read it, so
        ticking it did nothing at all. It matters most on a phone, where there
        is no hover: without it the only way to read a position's target and
        stop was to select the box, and selecting it also puts the context
        toolbar over the chart.
      */}
      {(hovered || selected || drawing.showLabels) && (
        <>
          <OuterPill
            cx={left + zoneWidth / 2} y={topY}
            text={topPillText} color={topPillColor} textColor={drawing.textColor ?? "#000000"} above
          />
          <OuterPill
            cx={left + zoneWidth / 2} y={bottomY}
            text={bottomPillText} color={bottomPillColor} textColor={drawing.textColor ?? "#000000"} above={false}
          />
        </>
      )}

      {/* Inner stats — only when selected and zone is tall enough */}
      {selected && profitZoneH > 32 && (
        <g style={{ pointerEvents: "none" }}>
          <text
            x={textX} y={profitCenterY + (profitZoneH > 56 ? -6 : 4)}
            textAnchor="middle" fill={profitColor}
            fontSize={13} fontWeight="700"
            fontFamily="var(--font-mono), monospace"
            opacity={0.85}
          >
            {isLong ? "+" : "-"}{pctProfit.toFixed(2)}%
          </text>
          {profitZoneH > 56 && (
            <text
              x={textX} y={profitCenterY + 12}
              textAnchor="middle" fill={profitColor}
              fontSize={10} opacity={0.5}
              fontFamily="var(--font-mono), monospace"
            >
              RR {rr.toFixed(2)}
            </text>
          )}
        </g>
      )}
      {selected && lossZoneH > 32 && (
        <g style={{ pointerEvents: "none" }}>
          <text
            x={textX} y={lossCenterY + 4}
            textAnchor="middle" fill={lossColor}
            fontSize={13} fontWeight="700"
            fontFamily="var(--font-mono), monospace"
            opacity={0.85}
          >
            {isLong ? "-" : "+"}{pctLoss.toFixed(2)}%
          </text>
        </g>
      )}

      {/* Handles — always mounted (never unmounted/remounted on hover) so a
          fast hover-then-grab never races the state update that would
          otherwise need to land first for the handle to exist to click on.
          Only their visibility is hover/selection-gated.

          `interactive` has to follow that same gate. Staying mounted is what
          makes the grab reliable, but `opacity: 0` is purely visual: a faded
          handle kept its full 32px grab circle, so on a phone — where there
          is no hover, and an unselected box therefore shows no handles at all
          — touching the box within reach of an invisible anchor resized the
          position instead of selecting it. Nothing on screen explained it. */}
      <g style={{ opacity: hovered || selected ? 1 : 0, transition: "opacity 80ms" }}>
        <DrawHandle x={left} y={yEntry} color={entryColor} selected={selected} interactive={handlesLive} cursor="move" onPointerDown={makeYDrag("entry")} />
        <DrawHandle x={left} y={yStop} color={lossColor} selected={selected} shape="square" interactive={handlesLive} cursor="ns-resize" onPointerDown={makeYDrag("stop")} />
        <DrawHandle x={left} y={yTarget} color={profitColor} selected={selected} shape="square" interactive={handlesLive} cursor="ns-resize" onPointerDown={makeYDrag("target")} />
        <DrawHandle
          x={xB}
          y={(Math.min(profitY1, lossY1) + Math.max(profitY2, lossY2)) / 2}
          color={entryColor}
          selected={selected}
          shape="square"
          interactive={handlesLive}
          cursor="ew-resize"
          onPointerDown={onRightHandleDrag}
        />
      </g>
    </g>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, IPriceLine, UTCTimestamp } from "lightweight-charts";
import { Check, X } from "lucide-react";
import { useBacktestStore, type Level } from "@/lib/backtest/backtest-store";
import { entryTypeFor, type Side } from "@/lib/backtest/engine";
import { useReplayStore } from "@/lib/replay/replay-store";
import { formatPrice, formatPriceForInput } from "@/lib/format";
import { cn } from "@/lib/utils";

const ENTRY = "#787b86";
const SL = "#f23645";
const TP = "#089981";

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  container: HTMLElement | null;
  plotWidth: number;
  paneHeight: number;
  renderTick: number;
  symbol: string;
  timeframe: string;
}

interface Row {
  level: Level;
  price: number;
  color: string;
  label: string;
  draggable: boolean;
}

/**
 * The backtest order on the chart, TradingView's long/short box: entry, stop
 * and target as lines with handles that are dragged into place. It shows the
 * draft being set up, then the working order, then the open position, all from
 * `backtest-store`; the panel only places, cancels and closes.
 *
 * The handles are HTML over the canvas, `touch-action: none` and pointer
 * captured, so a finger dragging a level is never taken over by the chart's
 * pan (the same problem, and fix, as `OrderLinesLayer`).
 */
export function BacktestOverlay({ chart, series, container, plotWidth, paneHeight, renderTick, symbol, timeframe }: Props) {
  void renderTick; // re-render on pan/zoom so the pixel geometry follows the chart
  const draft = useBacktestStore((s) => s.draft);
  const working = useBacktestStore((s) => s.working);
  const position = useBacktestStore((s) => s.position);
  const candles = useBacktestStore((s) => s.candles);
  const cursor = useReplayStore((s) => s.cursorIndex);
  const picking = useReplayStore((s) => s.picking);
  const last = candles[cursor];

  // A revealed candle rescales the price axis a frame after the store moves,
  // so look again then or the box sits on the previous scale.
  const [, setFrame] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setFrame((f) => f + 1)));
    return () => cancelAnimationFrame(id);
  }, [cursor]);

  let side: Side | null = null;
  let entry = 0;
  let sl = 0;
  let tp: number | null = null;
  let startTime = last?.time;
  let title = "";
  if (draft && last) {
    side = draft.side;
    entry = draft.market ? last.close : draft.entry;
    sl = draft.sl;
    tp = draft.tp;
    title = `${side === "long" ? "Long" : "Short"} ${entryTypeFor(side, entry, last.close)}`;
  } else if (working) {
    side = working.side;
    entry = working.price;
    sl = working.sl;
    tp = working.tp;
    title = `${side === "long" ? "Long" : "Short"} ${working.type} · waiting`;
  } else if (position) {
    side = position.side;
    entry = position.entry;
    sl = position.sl;
    tp = position.tp;
    startTime = position.entryTime;
    title = side === "long" ? "Long" : "Short";
  }

  // Axis labels, as native price lines so they sit on the price scale itself.
  const linesRef = useRef<IPriceLine[]>([]);
  useEffect(() => {
    if (!series || !side || picking) return;
    const mk = (price: number, color: string, t: string) =>
      series.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: t, lineVisible: false });
    const lines = [mk(entry, ENTRY, ""), mk(sl, SL, "SL")];
    if (tp != null) lines.push(mk(tp, TP, "TP"));
    linesRef.current = lines;
    return () => lines.forEach((l) => series.removePriceLine(l));
  }, [series, side, entry, sl, tp, picking]);

  const drag = useRef<{ level: Level; offset: number; id: number } | null>(null);

  if (!chart || !series || !container || !side || picking || !last) return null;

  const y = (p: number) => series.priceToCoordinate(p);
  const yEntry = y(entry);
  const ySl = y(sl);
  const yTp = tp != null ? y(tp) : null;
  if (yEntry == null || ySl == null) return null;

  const x0Raw = startTime != null ? chart.timeScale().timeToCoordinate(startTime as UTCTimestamp) : null;
  const x0 = Math.max(0, Math.min(plotWidth, x0Raw ?? 0));
  const risk = Math.abs(entry - sl);
  const rr = tp != null && risk > 0 ? Math.abs(tp - entry) / risk : null;
  const slR = position ? ((sl - entry) * (side === "long" ? 1 : -1) * position.size) / position.riskUsd : -1;

  const rows: Row[] = [
    {
      level: "entry",
      price: entry,
      color: ENTRY,
      label: `${title} ${formatPrice(entry)}`,
      draggable: !position,
    },
    {
      level: "sl",
      price: sl,
      color: SL,
      label: `SL ${formatPrice(sl)} · ${slR >= 0 ? "+" : "−"}${Math.abs(slR).toFixed(2)}R`,
      draggable: true,
    },
  ];
  if (tp != null) {
    rows.push({
      level: "tp",
      price: tp,
      color: TP,
      label: `TP ${formatPrice(tp)}${rr != null ? ` · ${rr.toFixed(2)}R` : ""}`,
      draggable: true,
    });
  }

  const priceAt = (clientY: number, offset: number) => {
    const rect = container.getBoundingClientRect();
    const p = series.coordinateToPrice(clientY - rect.top - offset);
    return p == null ? null : parseFloat(formatPriceForInput(p as number));
  };

  const onDown = (e: React.PointerEvent, row: Row) => {
    e.stopPropagation();
    if (!row.draggable || e.button > 0) return;
    e.preventDefault();
    const ly = y(row.price) ?? 0;
    const rect = container.getBoundingClientRect();
    drag.current = { level: row.level, offset: e.clientY - rect.top - ly, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    const p = priceAt(e.clientY, d.offset);
    if (p != null) useBacktestStore.getState().moveLevel(d.level, p);
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    e.stopPropagation();
    drag.current = null;
  };

  const bt = useBacktestStore.getState();
  const clampY = (v: number) => Math.max(10, Math.min(paneHeight - 10, v));
  const zone = (a: number, b: number, color: string) => (
    <div
      className="absolute"
      style={{ left: x0, width: Math.max(0, plotWidth - x0), top: Math.min(a, b), height: Math.abs(b - a), background: color }}
    />
  );

  const place = () => bt.placeDraft({ cursor, symbol, timeframe });

  return (
    <div className="pointer-events-none absolute left-0 top-0 z-20 overflow-hidden" style={{ width: plotWidth, height: paneHeight }}>
      {yTp != null && zone(yEntry, yTp, "rgba(8,153,129,0.16)")}
      {zone(yEntry, ySl, "rgba(242,54,69,0.16)")}
      {rows.map((row) => {
        const ly = y(row.price);
        if (ly == null) return null;
        return (
          <div key={row.level}>
            <div
              className="absolute"
              style={{ left: 0, width: plotWidth, top: ly, borderTop: `1px ${row.level === "entry" ? "solid" : "dashed"} ${row.color}` }}
            />
            <div
              data-bt-level={row.level}
              className={cn(
                "pointer-events-auto absolute flex h-6 -translate-y-1/2 select-none items-center gap-1 whitespace-nowrap rounded px-1.5 text-[11px] font-semibold tabular-nums text-white shadow [@media(pointer:coarse)]:h-8",
                row.draggable ? "cursor-ns-resize" : "cursor-default",
              )}
              style={{ right: 8, top: clampY(ly), background: row.color, touchAction: "none" }}
              onPointerDown={(e) => onDown(e, row)}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onContextMenu={(e) => e.preventDefault()}
            >
              {row.draggable && <span className="opacity-70">⇕</span>}
              <span>{row.label}</span>
              {row.level === "tp" && (
                <ChipBtn label="Remove take-profit" onClick={() => bt.moveLevel("tp", null)}>
                  <X className="h-3 w-3" />
                </ChipBtn>
              )}
              {row.level === "entry" && tp == null && (
                <ChipBtn
                  label="Add take-profit"
                  onClick={() => bt.moveLevel("tp", entry + (entry - sl) * 2)}
                >
                  +TP
                </ChipBtn>
              )}
              {row.level === "entry" && draft && !draft.market && (
                <ChipBtn label="Back to market" onClick={() => bt.updateDraft({ market: true })}>
                  Mkt
                </ChipBtn>
              )}
              {row.level === "entry" && draft && (
                <>
                  <ChipBtn label="Place order" onClick={place} className="bg-tv-blue">
                    <Check className="h-3.5 w-3.5" />
                  </ChipBtn>
                  <ChipBtn label="Cancel" onClick={() => bt.cancelDraft()}>
                    <X className="h-3.5 w-3.5" />
                  </ChipBtn>
                </>
              )}
              {row.level === "entry" && working && (
                <ChipBtn label="Cancel order" onClick={() => bt.cancelWorking()}>
                  <X className="h-3.5 w-3.5" />
                </ChipBtn>
              )}
              {row.level === "entry" && position && (
                <ChipBtn label="Close at market" onClick={() => bt.closeNow(cursor)}>
                  <X className="h-3.5 w-3.5" />
                </ChipBtn>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChipBtn({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "ml-0.5 flex h-5 min-w-5 items-center justify-center rounded bg-black/25 px-1 text-[10px] font-bold hover:bg-black/40 [@media(pointer:coarse)]:h-6 [@media(pointer:coarse)]:min-w-6",
        className,
      )}
    >
      {children}
    </button>
  );
}

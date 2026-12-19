"use client";

import { useEffect, useMemo, useState } from "react";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { ChevronLeft, ChevronRight, List, Tag, X } from "lucide-react";
import { filteredTrades, useStrategyStore } from "@/lib/strategy/strategy-store";
import type { Trade } from "@/lib/strategy/vwap-reversion";
import { findVariant } from "@/lib/strategy/report";
import { useReplayStore } from "@/lib/replay/replay-store";
import { useMobileStore } from "@/lib/store/mobile-store";
import { useChartStore } from "@/lib/store/chart-store";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { fmtDate, fmtR, fmtTime, levelName, REASON_SHORT, rTone } from "./strategy-format";

const BAR = 300; // the strategy runs on 5-minute bars
const ENTRY = "#787b86";
const SL = "#f23645";
const TP = "#089981";

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  plotWidth: number;
  paneHeight: number;
  renderTick: number;
  symbol: string;
  timeframe: string;
  mobile: boolean;
}

/**
 * The selected backtest trade drawn on the chart, read-only: the signal, the
 * entry, stop and first target as a long/short box from entry to where the plan
 * ended (first target or stop), and a short mark where the trade really closed. A small card on top steps to the previous or next trade.
 */
export function StrategyTradeOverlay({ chart, series, plotWidth, paneHeight, renderTick, symbol, timeframe, mobile }: Props) {
  void renderTick; // re-render on pan/zoom so the geometry follows the chart
  const report = useStrategyStore((s) => s.report);
  const selectedId = useStrategyStore((s) => s.selectedId);
  const variantKey = useStrategyStore((s) => s.variantKey);
  const sample = useStrategyStore((s) => s.sample);
  const kind = useStrategyStore((s) => s.kind);
  const filter = useStrategyStore((s) => s.filter);
  const order = useStrategyStore((s) => s.order);
  const labels = useStrategyStore((s) => s.labels);
  const cursor = useReplayStore((s) => s.cursorIndex);
  const loading = useReplayStore((s) => s.loading);

  // Revealed bars rescale the price axis a frame after the store moves.
  const [, setFrame] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setFrame((f) => f + 1)));
    return () => cancelAnimationFrame(id);
  }, [cursor, loading]);

  const variant = report ? findVariant(report, variantKey) : undefined;
  const list = useMemo(
    () => (variant && report ? filteredTrades(variant.trades, report.cut, sample, kind, filter, order) : []),
    [variant, report, sample, kind, filter, order],
  );
  const t = selectedId != null ? variant?.trades.find((x) => x.id === selectedId) : undefined;

  if (!report || !variant || !t || !chart || !series) return null;
  const onSymbol = symbol === (variant.symbol ?? report.data.symbol) && timeframe === "5m";
  // The list the panel shows, its filters and order included.
  const at = list.findIndex((x) => x.id === t.id);
  // Previous and next as the list shows them; a trade outside the list steps to its nearest neighbours.
  const before = (x: Trade) => (order === "oldest" ? x.entryTime < t.entryTime : x.entryTime > t.entryTime);
  const prev = at >= 0 ? list[at - 1] : list.filter(before).at(-1);
  const next = at >= 0 ? list[at + 1] : list.find((x) => x.entryTime !== t.entryTime && !before(x));
  const step = (n: Trade | undefined) => {
    if (n) useStrategyStore.getState().show(n);
  };

  const card = (
    <div
      className={cn(
        "pointer-events-auto absolute z-30 flex max-w-[calc(100%-16px)] items-center gap-1 rounded border border-tv-border bg-tv-panel/95 px-1 py-0.5 text-[11px] shadow",
        // On a phone the legend fills the top of the pane, so the card sits at its foot.
        mobile ? "left-1/2 -translate-x-1/2" : "right-2 top-2",
      )}
      style={mobile ? { top: Math.max(8, paneHeight - 44) } : undefined}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <IconBtn label="Previous trade" disabled={!prev} onClick={() => step(prev)}>
        <ChevronLeft className="h-3.5 w-3.5" />
      </IconBtn>
      <span className="min-w-0 truncate px-1 tabular-nums">
        <span className={t.side === "long" ? "text-tv-green" : "text-tv-red"}>{t.side === "long" ? "Long" : "Short"}</span>{" "}
        {fmtDate(t.entryTime)} {fmtTime(t.entryTime)} ·{" "}
        <span className={cn("font-semibold", rTone(t.r))}>{fmtR(t.r)}</span>{" "}
        <span className="text-tv-text-muted">{REASON_SHORT[t.reason]}</span>
      </span>
      <IconBtn label="Next trade" disabled={!next} onClick={() => step(next)}>
        <ChevronRight className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn
        label="Trade list"
        onClick={() => {
          if (mobile) useMobileStore.getState().openSheet("strategy");
          else useChartStore.getState().setRightSidebarTab("strategy");
        }}
      >
        <List className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn label={labels ? "Hide labels" : "Show labels"} pressed={labels} onClick={() => useStrategyStore.getState().toggleLabels()}>
        <Tag className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn label="Hide trade" onClick={() => useStrategyStore.getState().clearSelection()}>
        <X className="h-3.5 w-3.5" />
      </IconBtn>
    </div>
  );

  if (!onSymbol || loading) return card;
  return (
    <>
      {card}
      <TradeDrawing chart={chart} series={series} t={t} plotWidth={plotWidth} paneHeight={paneHeight} markBottom={mobile ? 52 : 4} labels={labels} />
    </>
  );
}

function IconBtn({
  label,
  disabled,
  pressed,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded p-1 text-tv-text-muted hover:text-tv-text active:bg-tv-panel-hover disabled:opacity-30 [@media(pointer:coarse)]:p-1.5",
        pressed && "text-tv-blue",
      )}
    >
      {children}
    </button>
  );
}

function TradeDrawing({
  chart,
  series,
  t,
  plotWidth,
  paneHeight,
  markBottom,
  labels,
}: {
  markBottom: number;
  labels: boolean;
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
  t: Trade;
  plotWidth: number;
  paneHeight: number;
}) {
  const ts = chart.timeScale();
  const spacing = ts.options().barSpacing;
  // An instant to a pixel: bars are drawn centred on their open time, so an
  // instant inside a bar sits at its share of the bar's width.
  const x = (time: number): number | null => {
    const open = time - (time % BAR);
    for (let k = 0; k < 3; k++) {
      const c = ts.timeToCoordinate((open - k * BAR) as UTCTimestamp);
      if (c != null) return c - spacing / 2 + ((time - open) / BAR + k) * spacing;
    }
    return null;
  };
  const y = (p: number) => series.priceToCoordinate(p);

  const xIn = x(t.entryTime);
  const xOut = x(t.exitTime);
  // The box runs to where the plan ended (first target or stop), even when the
  // trade closed earlier; the real exit is a short mark inside it.
  const xEnd = x(Math.max(t.boxEnd ?? t.exitTime, t.exitTime));
  const yE = y(t.entry);
  const yS = y(t.stop);
  const yT = y(t.target0);
  const yX = y(t.exit);
  if (xIn == null || yE == null || yS == null) return null;
  const right = xEnd ?? xOut ?? plotWidth;
  const w = Math.max(2, right - xIn);
  const clip = (v: number) => Math.max(-20, Math.min(plotWidth + 20, v));

  const pdName = t.entryKind === "pdn" ? "Rejection" : t.entryKind === "pdr" ? "Sweep" : t.entryKind === "pdb" ? "Breakout" : null;
  const marks: { time: number; label: string }[] =
    pdName
      ? [{ time: t.entryBar + BAR / 2, label: `${pdName} ${(t.entryKind === "pdb" ? t.side === "long" : t.side === "short") ? "PDH" : "PDL"}` }]
    : t.entryKind === "amd"
      ? [
          ...(t.structTime != null ? [{ time: t.structTime + BAR / 2, label: t.side === "long" ? "Structure low" : "Structure high" }] : []),
          { time: t.extremeTime + BAR / 2, label: "Sweep" },
          { time: t.reentryTime + BAR / 2, label: "Reclaim" },
        ]
    : t.entryKind && t.entryKind !== "reversion"
      ? [{ time: t.extremeTime + BAR / 2, label: t.entryKind === "band_jump" ? "Band jump" : "VWAP break" }]
      : [
          { time: t.extremeTime + BAR / 2, label: `RSI ${t.minRsi.toFixed(0)}` },
          { time: t.reentryTime + BAR / 2, label: "RSI back" },
          { time: t.crossTime + BAR / 2, label: "Stoch" },
        ];
  // Two marks on the same bar read as one.
  const seen = new Set<number>();

  return (
    <div className="pointer-events-none absolute left-0 top-0 z-20 overflow-hidden" style={{ width: plotWidth, height: paneHeight }}>
      {yT != null && (
        <div
          className="absolute"
          style={{ left: clip(xIn), width: w, top: Math.min(yE, yT), height: Math.abs(yT - yE), background: "rgba(8,153,129,0.16)" }}
        />
      )}
      <div
        className="absolute"
        style={{ left: clip(xIn), width: w, top: Math.min(yE, yS), height: Math.abs(yS - yE), background: "rgba(242,54,69,0.16)" }}
      />
      <HLine x={xIn} w={w} y={yE} color={ENTRY} label={labels ? formatPrice(t.entry) : null} solid plotWidth={plotWidth} />
      <HLine x={xIn} w={w} y={yS} color={SL} label={labels ? `SL ${formatPrice(t.stop)}` : null} plotWidth={plotWidth} />
      {yT != null && <HLine x={xIn} w={w} y={yT} color={TP} label={labels ? `${levelName(t.targetLevel0)} ${formatPrice(t.target0)}` : null} plotWidth={plotWidth} />}
      {xOut != null && yX != null && (
        // The result is on the card above, so the exit is only a short mark here.
        <div className="absolute -translate-y-1/2" style={{ left: xOut - 9, top: yX }}>
          <div className="h-[3px] w-[18px] rounded-sm" style={{ background: t.r > 0 ? TP : SL, boxShadow: "0 0 0 1px #fff" }} />
          {labels && (
            <div className="absolute left-[22px] top-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-black/60 px-0.5 text-[9px] leading-3 text-white">
              Closed {formatPrice(t.exit)}
            </div>
          )}
        </div>
      )}
      {marks.map((m) => {
        const mx = x(m.time);
        if (mx == null || seen.has(Math.round(mx))) return null;
        seen.add(Math.round(mx));
        const row = seen.size - 1; // marks a bar or two apart stack instead of overlapping
        return (
          <div key={m.label} className="absolute bottom-0 top-0" style={{ left: mx }}>
            <div className="absolute bottom-0 top-0 border-l border-dashed border-tv-blue/50" />
            {labels && (
              <div
                className="absolute -translate-x-1/2 whitespace-nowrap rounded bg-tv-blue/60 px-0.5 text-[9px] leading-3 text-white"
                style={{ bottom: markBottom + row * 13 }}
              >
                {m.label}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A price line across the box. Its label is small and sits just past the
 * box's right end, so the candles inside the trade stay in view; near the
 * price axis it tucks inside the box's end instead.
 */
function HLine({
  x,
  w,
  y,
  color,
  label,
  solid,
  plotWidth,
}: {
  x: number;
  w: number;
  y: number;
  color: string;
  label: string | null;
  solid?: boolean;
  plotWidth: number;
}) {
  const end = x + w;
  const inside = end > plotWidth - 80;
  return (
    <>
      <div className="absolute" style={{ left: x, width: w, top: y, borderTop: `1px ${solid ? "solid" : "dashed"} ${color}` }} />
      {label && (
        <div
          className={cn(
            "absolute -translate-y-1/2 whitespace-nowrap rounded px-0.5 text-[9px] font-medium leading-3 tabular-nums text-white opacity-75",
            inside && "-translate-x-full",
          )}
          style={{ left: inside ? Math.min(end, plotWidth) - 2 : end + 2, top: y, background: color }}
        >
          {label}
        </div>
      )}
    </>
  );
}

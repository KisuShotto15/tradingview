"use client";

import type { Dispatch, SetStateAction } from "react";
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import { useChartStore, type IndicatorKey } from "@/lib/store/chart-store";
import { snapSmoothAutoscale } from "./smoothAutoscale";

export type SubPaneKey = "rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu";

interface Props {
  paneOffsets: { top: number; height: number }[];
  indicators: Record<IndicatorKey, boolean>;
  indicatorPaneIdx: Record<SubPaneKey, number>;
  logScale: boolean;
  indicatorLogScale: Partial<Record<IndicatorKey, boolean>>;
  autoScaleOn: Record<string, boolean>;
  setAutoScaleOn: Dispatch<SetStateAction<Record<string, boolean>>>;
  /** A getter, not the chart: the chart is created after the first render. */
  getChart: () => IChartApi | null;
  /** The series whose price scale a pane's A button drives. */
  seriesFor: (key: "main" | IndicatorKey) => ISeriesApi<SeriesType> | null | undefined;
}

/**
 * The A (auto scale) and L (logarithmic) buttons, at the bottom-right of each
 * pane, just above the next pane separator / time axis.
 */
export function PaneScaleButtons({
  paneOffsets,
  indicators,
  indicatorPaneIdx,
  logScale,
  indicatorLogScale,
  autoScaleOn,
  setAutoScaleOn,
  getChart,
  seriesFor,
}: Props) {
  return (
    <>
      {paneOffsets.map((p, paneIdx) => {
        // A pane collapsed to nothing (sub-panes hidden by a double-click, or
        // another pane maximised) has no scale to set. Its buttons used to stay,
        // stacked at the main pane's bottom edge on top of the main pane's own
        // A and L, which then looked like they had vanished.
        if (p.height < 24) return null;
        // Resolve which indicator owns this pane (for log scale state)
        let key: "main" | IndicatorKey = "main";
        if (paneIdx > 0) {
          for (const k of [
            "rsi",
            "stochrsi",
            "macd",
            "adx",
            "squeeze",
            "vumanchu",
          ] as const) {
            if (indicatorPaneIdx[k] === paneIdx && indicators[k]) {
              key = k;
              break;
            }
          }
        }
        const isLog =
          key === "main" ? logScale : !!indicatorLogScale[key as IndicatorKey];
        const toggleLog = () => {
          if (key === "main") {
            useChartStore.getState().setLogScale(!logScale);
          } else {
            useChartStore
              .getState()
              .setIndicatorLogScale(key as IndicatorKey, !isLog);
          }
        };
        /*
         * Toggle, not a one-shot "fit".
         *
         * It always set `autoScale: true`, while rendering as a pressed
         * toggle with `aria-pressed` — so it lit up, said it was on, and
         * tapping it did nothing you could see. Auto-scale is on by default,
         * which made it look permanently stuck. Turning it *off* is the half
         * that matters: it is what lets the price axis be dragged to a scale
         * of your own and have it stay there.
         */
        const toggleAutoScale = () => {
          if (!getChart()) return;
          const next = !(autoScaleOn[key] ?? true);
          // The price axis only — matching TradingView's "Auto" button, this
          // must NOT touch pan/zoom (timeScale) at all.
          // Handed back to auto: fit at once rather than ease from a stale range.
          if (next) snapSmoothAutoscale(getChart());
          seriesFor(key)?.priceScale().applyOptions({ autoScale: next });
          setAutoScaleOn((prev) => ({ ...prev, [key]: next }));
        };
        const autoScaleActive = autoScaleOn[key] ?? true;
        return (
          <div
            key={paneIdx}
            style={{
              top: p.top + p.height - 23,
              right: 4,
            }}
            // Above BarCountdown's crosshair label (z-20), and the crosshair
            // is cleared on entry: the price under a cursor aiming at A or L
            // was drawn right over them.
            className="pointer-events-auto absolute z-30 flex items-center gap-0.5 [@media(hover:none)]:gap-1"
            data-no-crosshair=""
            onPointerEnter={() => getChart()?.clearCrosshairPosition()}
            /* The cluster sits inside the element lightweight-charts was
               built on, so a tap here also reaches the chart's own handlers
               and leaves a crosshair stuck on screen — a scale button should
               not be summoning a cursor. */
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            {/* Scale toggles.
                These sit over the price axis, where every pixel competes with
                the axis labels, and auto-scale is on by default — so a filled
                box for the *resting* state meant every pane carried two bright
                blocks at all times. An outline at rest is only marginally
                quieter: it is still a box. So: no box at all at rest, just
                dim text, and a solid light plate once the state is the
                non-default one — the fill is the whole signal, so it has to
                be unmistakable when it is there. */}
            {/* `title` says what the tap will do, so it changes with the
                state; `aria-label` is the control's stable name. */}
            <button
              onClick={toggleAutoScale}
              title={autoScaleActive ? "Auto scale on — tap to set the scale yourself" : "Auto scale off — tap to fit the data"}
              aria-label="Auto scale"
              aria-pressed={autoScaleActive}
              className={`flex h-[18px] w-[18px] [@media(hover:none)]:h-6 [@media(hover:none)]:w-6 items-center justify-center rounded-[3px] text-[9px] font-semibold leading-none transition-colors ${
                autoScaleActive
                  ? "bg-tv-text/90 text-tv-bg"
                  : "text-tv-text-dim hover:text-tv-text"
              }`}
            >
              A
            </button>
            <button
              onClick={toggleLog}
              // "L" is TradingView's Logarithmic toggle; "Switch to linear" on
              // the pressed button read as if L stood for linear.
              title={isLog ? "Logarithmic scale: on" : "Logarithmic scale: off"}
              aria-label="Logarithmic scale"
              aria-pressed={isLog}
              className={`flex h-[18px] w-[18px] [@media(hover:none)]:h-6 [@media(hover:none)]:w-6 items-center justify-center rounded-[3px] text-[9px] font-semibold leading-none transition-colors ${
                isLog
                  ? "bg-tv-text/90 text-tv-bg"
                  : "text-tv-text-dim hover:text-tv-text"
              }`}
            >
              L
            </button>
          </div>
        );
      })}
    </>
  );
}

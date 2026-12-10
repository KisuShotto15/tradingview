"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { IChartApi } from "lightweight-charts";
import { useChartStore, type IndicatorKey } from "@/lib/store/chart-store";

interface Refs {
  containerRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<IChartApi | null>;
}

interface PaneState {
  /** The study that owns each pane, by pane index; index 0 is the price pane. */
  paneOwners: (IndicatorKey | null)[];
  subPanesHidden: boolean;
  maximizedPane: IndicatorKey | null;
  mainPaneStretch: number;
  /** Not read: listed so the saved heights are re-applied whenever the panes are rebuilt. */
  indicators: unknown;
  indicatorOverlays: unknown;
}

/**
 * Pane heights dragged by hand survive a reload.
 *
 * lightweight-charts resizes two neighbouring panes when its separator is
 * dragged, by changing their stretch factors, and says nothing about it; a
 * reload then rebuilt every sub-pane at its default height. The factors are
 * saved per owning study (indices shift as studies come and go) and relative
 * to the price pane, whose own factor differs between phone and desktop.
 * Saved on release of a separator drag only, so a default height is never
 * written down as a choice.
 *
 * Call it after the sub-pane builders, which give every new pane its default,
 * and before the maximize effect: effects run in the order they are declared.
 * `e2e/pane-resize-persist.e2e.cjs` covers it.
 */
export function usePaneStretchPersistence(
  { containerRef, chartRef }: Refs,
  { paneOwners, subPanesHidden, maximizedPane, mainPaneStretch, indicators, indicatorOverlays }: PaneState,
  recomputePaneOffsets: () => void,
) {
  const paneOwnersRef = useRef(paneOwners);
  // eslint-disable-next-line react-hooks/refs -- latest value for the listeners below, which outlive this render
  paneOwnersRef.current = paneOwners;
  const paneLayoutRef = useRef({ subPanesHidden, maximizedPane });
  // eslint-disable-next-line react-hooks/refs -- latest value for the listeners below, which outlive this render
  paneLayoutRef.current = { subPanesHidden, maximizedPane };

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || subPanesHidden || maximizedPane) return;
    const saved = useChartStore.getState().paneStretch;
    const panes = chart.panes();
    let changed = false;
    try {
      panes.forEach((p, i) => {
        const key = paneOwnersRef.current[i];
        const r = key ? saved[key] : undefined;
        if (i === 0 || !r || !(r > 0)) return;
        p.setStretchFactor(r * mainPaneStretch);
        changed = true;
      });
    } catch {
      return;
    }
    if (changed) requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators, indicatorOverlays, mainPaneStretch, subPanesHidden, maximizedPane]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let resizing = false;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      resizing = !!t && el.contains(t) && t.style?.cursor === "row-resize";
    };
    const onUp = () => {
      if (!resizing) return;
      resizing = false;
      requestAnimationFrame(() => {
        const chart = chartRef.current;
        const { subPanesHidden: hiddenNow, maximizedPane: maxNow } = paneLayoutRef.current;
        if (!chart || hiddenNow || maxNow) return;
        const panes = chart.panes();
        const main = panes[0]?.getStretchFactor() ?? 0;
        if (!(main > 0)) return;
        const next = { ...useChartStore.getState().paneStretch };
        panes.forEach((p, i) => {
          const key = paneOwnersRef.current[i];
          const f = p.getStretchFactor();
          if (i > 0 && key && f > 0) next[key] = f / main;
        });
        // The price pane may have been dragged too: re-express every pane
        // against the factor the price pane is put back to on the next load.
        useChartStore.getState().setPaneStretch(next);
      });
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

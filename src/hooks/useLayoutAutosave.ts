"use client";

import { useEffect } from "react";
import { useChartStore } from "@/lib/store/chart-store";
import { makeOpenLayoutDirtyCheck } from "@/lib/chart/saved-layouts";

/** Quiet time after the last change before the open layout is written. */
const AUTOSAVE_MS = 800;

/**
 * Seeds the first saved layout from the live state, then — while Autosave is
 * on — writes every change of a layout-owned field into the open layout, so
 * switching away and back finds it as it was left. Debounced: a drag through
 * a study's inputs is one save, not one per keystroke.
 */
export function useLayoutAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const dirty = makeOpenLayoutDirtyCheck();
    const check = () => {
      const st = useChartStore.getState();
      if (!st.layoutAutosave) return;
      const open = st.savedLayouts.find((l) => l.id === st.activeLayoutId);
      if (!open) {
        st.ensureLayouts();
        return;
      }
      if (!dirty(st)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const now = useChartStore.getState();
        if (now.layoutAutosave) now.saveLayout();
      }, AUTOSAVE_MS);
    };
    const start = () => {
      useChartStore.getState().ensureLayouts();
      return useChartStore.subscribe(check);
    };
    let unsub: (() => void) | null = null;
    if (useChartStore.persist.hasHydrated()) unsub = start();
    const unHyd = useChartStore.persist.onFinishHydration(() => {
      unsub?.();
      unsub = start();
    });
    return () => {
      unsub?.();
      unHyd();
      if (timer) clearTimeout(timer);
    };
  }, []);
}

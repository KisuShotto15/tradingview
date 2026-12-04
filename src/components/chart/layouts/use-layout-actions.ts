"use client";

import { useChartStore } from "@/lib/store/chart-store";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { useAuth } from "@/lib/supabase/auth-context";
import { deleteDrawingsCloud, insertDrawing } from "@/lib/supabase/drawings-data";
import { drawingInLayout, layoutDiffers } from "@/lib/chart/saved-layouts";
import type { Drawing } from "@/lib/drawings/types";

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Whether the open layout has edits Autosave has not stored. */
export function openLayoutDirty(): boolean {
  const st = useChartStore.getState();
  const open = st.savedLayouts.find((l) => l.id === st.activeLayoutId);
  return !!open && layoutDiffers(open.state, st);
}

/**
 * The layout operations that reach past the chart store: drawings live in
 * their own store and table, so copying a layout copies them and deleting one
 * deletes them, and leaving a layout with unsaved edits asks first (only
 * possible with Autosave off — with it on there is nothing to lose).
 */
export function useLayoutActions() {
  const { user } = useAuth();

  /** `null` = the user cancelled; otherwise whether to save on the way out. */
  function confirmLeave(): boolean | null {
    const st = useChartStore.getState();
    if (st.layoutAutosave || !openLayoutDirty()) return st.layoutAutosave;
    const open = st.savedLayouts.find((l) => l.id === st.activeLayoutId);
    return window.confirm(
      `Save the changes to "${open?.name ?? "this layout"}" before leaving it?\n\nOK saves them, Cancel discards them.`,
    );
  }

  function leaveSelection() {
    const d = useDrawingsStore.getState();
    d.setSelected(null);
    d.resetPlacement();
  }

  function open(id: string) {
    if (id === useChartStore.getState().activeLayoutId) return;
    const save = confirmLeave();
    if (save === null) return;
    leaveSelection();
    useChartStore.getState().switchLayout(id, { saveCurrent: save });
  }

  function create(name: string) {
    const save = confirmLeave();
    if (save === null) return;
    leaveSelection();
    useChartStore.getState().createLayout(name, { saveCurrent: save });
  }

  /** "Make a copy…": the open layout as it is now, drawings included. */
  async function copy(name: string) {
    const from = useChartStore.getState().activeLayoutId;
    leaveSelection();
    const id = useChartStore.getState().copyLayout(name);
    const store = useDrawingsStore.getState();
    const copies = store.drawings
      .filter((d) => drawingInLayout(d, from))
      .map((d) => ({ ...d, id: newId(), layoutId: id, alert: d.alert ? { ...d.alert, enabled: false } : d.alert }) as Drawing);
    if (copies.length === 0) return;
    store.setDrawings([...store.drawings, ...copies]);
    if (user) for (const d of copies) await insertDrawing(d);
  }

  /** Delete a layout that is not open, and every drawing that belongs to it. */
  async function remove(id: string) {
    const st = useChartStore.getState();
    if (id === st.activeLayoutId) return;
    const layout = st.savedLayouts.find((l) => l.id === id);
    if (!layout) return;
    if (!window.confirm(`Delete the layout "${layout.name}" and its drawings?`)) return;
    st.deleteLayout(id);
    const store = useDrawingsStore.getState();
    const gone = store.drawings.filter((d) => drawingInLayout(d, id)).map((d) => d.id);
    if (gone.length > 0) {
      const set = new Set(gone);
      store.setDrawings(store.drawings.filter((d) => !set.has(d.id)));
      if (user) await deleteDrawingsCloud(gone);
    }
  }

  return { open, create, copy, remove };
}

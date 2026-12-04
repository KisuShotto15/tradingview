"use client";

import { useState } from "react";
import { Copy, FilePlus2, Pencil, Save, Smile } from "lucide-react";
import { MobileSheet } from "./MobileSheet";
import { useMobileStore } from "@/lib/store/mobile-store";
import { useChartStore } from "@/lib/store/chart-store";
import {
  LayoutIconDialog,
  LayoutNameDialog,
  LayoutQuickSwitch,
  LayoutRow,
  sortedLayouts,
  useOpenLayout,
} from "@/components/chart/layouts/SavedLayoutMenu";
import { useLayoutActions } from "@/components/chart/layouts/use-layout-actions";
import { cn } from "@/lib/utils";

/** The header's layout menu, as a phone sheet: actions on top, every layout below. */
export function MobileLayoutsSheet() {
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const { savedLayouts, activeLayoutId, autosave, open, dirty } = useOpenLayout();
  const saveLayout = useChartStore((s) => s.saveLayout);
  const setAutosave = useChartStore((s) => s.setLayoutAutosave);
  const renameLayout = useChartStore((s) => s.renameLayout);
  const toggleStar = useChartStore((s) => s.toggleLayoutStar);
  const actions = useLayoutActions();
  const [prompt, setPrompt] = useState<null | "create" | "rename" | "copy" | "icon">(null);
  const name = open?.name ?? "Layout";

  const row = "flex w-full items-center gap-3 px-4 py-3 text-left text-sm active:bg-tv-panel-hover";

  return (
    <MobileSheet title="Layouts" onClose={closeSheet}>
      <div className="border-b border-tv-border px-4 py-3">
        <div className="text-sm font-semibold text-tv-text">{name}</div>
        <div className="text-xs text-tv-text-muted">{dirty ? "Unsaved changes" : "Saved"}</div>
        <div className="mt-2">
          <LayoutQuickSwitch size="lg" />
        </div>
      </div>
      <button className={cn(row, !dirty && "opacity-50")} onClick={() => saveLayout()}>
        <Save className="h-4 w-4 text-tv-text-muted" /> Save layout
      </button>
      <button className={row} onClick={() => setAutosave(!autosave)} role="switch" aria-checked={autosave}>
        <span className="h-4 w-4" />
        <span className="flex-1">Autosave</span>
        <span className={cn("relative h-5 w-9 rounded-full", autosave ? "bg-tv-text" : "bg-tv-border")}>
          <span
            className={cn(
              "absolute top-0.5 h-4 w-4 rounded-full bg-tv-panel transition-all",
              autosave ? "left-4.5" : "left-0.5",
            )}
          />
        </span>
      </button>
      <button className={row} onClick={() => setPrompt("copy")}>
        <Copy className="h-4 w-4 text-tv-text-muted" /> Make a copy…
      </button>
      <button className={row} onClick={() => setPrompt("rename")}>
        <Pencil className="h-4 w-4 text-tv-text-muted" /> Rename…
      </button>
      <button className={row} onClick={() => setPrompt("icon")}>
        <Smile className="h-4 w-4 text-tv-text-muted" /> Change icon…
      </button>
      <button className={row} onClick={() => setPrompt("create")}>
        <FilePlus2 className="h-4 w-4 text-tv-text-muted" /> Create new layout…
      </button>
      <div className="mt-2 border-t border-tv-border px-4 pb-1 pt-3 text-[11px] uppercase tracking-wide text-tv-text-muted">
        Layouts
      </div>
      <div className="px-2 pb-4">
        {sortedLayouts(savedLayouts).map((l) => (
          <LayoutRow
            key={l.id}
            layout={l}
            active={l.id === activeLayoutId}
            touch
            onOpen={() => {
              actions.open(l.id);
              closeSheet();
            }}
            onStar={() => toggleStar(l.id)}
            onDelete={() => void actions.remove(l.id)}
          />
        ))}
      </div>

      {prompt === "icon" && <LayoutIconDialog onClose={() => setPrompt(null)} />}
      {prompt === "create" && (
        <LayoutNameDialog
          title="Create new layout"
          initial="Untitled"
          confirm="Create"
          onSubmit={(n) => {
            actions.create(n);
            closeSheet();
          }}
          onClose={() => setPrompt(null)}
        />
      )}
      {prompt === "rename" && (
        <LayoutNameDialog
          title="Rename layout"
          initial={name}
          confirm="Rename"
          onSubmit={(n) => renameLayout(activeLayoutId, n)}
          onClose={() => setPrompt(null)}
        />
      )}
      {prompt === "copy" && (
        <LayoutNameDialog
          title="Make a copy"
          initial={`${name} copy`}
          confirm="Copy"
          onSubmit={(n) => {
            void actions.copy(n);
            closeSheet();
          }}
          onClose={() => setPrompt(null)}
        />
      )}
    </MobileSheet>
  );
}

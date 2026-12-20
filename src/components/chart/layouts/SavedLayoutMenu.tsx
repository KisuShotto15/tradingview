"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Star, Trash2, Check } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useChartStore } from "@/lib/store/chart-store";
import {
  layoutSummary,
  makeOpenLayoutDirtyCheck,
  recentLayouts,
  type SavedLayout,
} from "@/lib/chart/saved-layouts";
import { cn } from "@/lib/utils";
import { useLayoutActions } from "./use-layout-actions";
import { WatchlistIconGrid } from "@/components/watchlist/WatchlistIcons";

/** What a layout's round button shows: its emoji, or its name's first letter. */
function LayoutGlyph({ layout }: { layout: SavedLayout }) {
  if (layout.icon) return <span className="text-[14px] leading-none">{layout.icon}</span>;
  return (
    <span className="text-[11px] font-semibold uppercase leading-none">
      {layout.name.trim().charAt(0) || "?"}
    </span>
  );
}

/**
 * One round button per layout, beside the layout name — the same quick switch
 * the watchlist panel has for its lists. In creation order, so a layout's
 * button stays where it was however recently it was opened.
 */
export function LayoutQuickSwitch({ size = "sm" }: { size?: "sm" | "lg" }) {
  const savedLayouts = useChartStore((s) => s.savedLayouts);
  const activeLayoutId = useChartStore((s) => s.activeLayoutId);
  const actions = useLayoutActions();
  if (savedLayouts.length < 2) return null;
  return (
    <div
      className="no-scrollbar flex items-center gap-1 overflow-x-auto"
      role="tablist"
      aria-label="Layouts"
    >
      {savedLayouts.map((l) => {
        const on = l.id === activeLayoutId;
        return (
          <button
            key={l.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-label={`Layout ${l.name}`}
            title={`${l.name} — ${layoutSummary(l.state)}`}
            onClick={() => actions.open(l.id)}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full border transition-colors",
              size === "lg" ? "h-9 w-9" : "h-6 w-6",
              on
                ? l.icon
                  ? "border-tv-text bg-tv-panel-hover"
                  : "border-tv-text bg-tv-text text-tv-bg"
                : "border-tv-border text-tv-text-muted hover:border-tv-text-muted hover:text-tv-text",
            )}
          >
            <LayoutGlyph layout={l} />
          </button>
        );
      })}
    </div>
  );
}

/** Emoji picker for the open layout's quick-switch button. */
export function LayoutIconDialog({ onClose }: { onClose: () => void }) {
  const activeLayoutId = useChartStore((s) => s.activeLayoutId);
  const current = useChartStore(
    (s) => s.savedLayouts.find((l) => l.id === s.activeLayoutId)?.icon,
  );
  const setIcon = useChartStore((s) => s.setLayoutIcon);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xs bg-tv-panel">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Layout icon</DialogTitle>
        </DialogHeader>
        <WatchlistIconGrid
          current={current}
          onPick={(icon) => {
            setIcon(activeLayoutId, icon);
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

const dirtyCheck = makeOpenLayoutDirtyCheck();

/** The open layout and whether it has unsaved edits. */
export function useOpenLayout() {
  const savedLayouts = useChartStore((s) => s.savedLayouts);
  const activeLayoutId = useChartStore((s) => s.activeLayoutId);
  const autosave = useChartStore((s) => s.layoutAutosave);
  const open = savedLayouts.find((l) => l.id === activeLayoutId);
  const dirty = useChartStore(dirtyCheck);
  return { savedLayouts, activeLayoutId, autosave, open, dirty };
}

/** Name prompt shared by Create / Rename / Make a copy. */
export function LayoutNameDialog({
  title,
  initial,
  confirm,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  confirm: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xs bg-tv-panel">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onSubmit(name.trim());
            onClose();
          }}
          className="flex flex-col gap-3"
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Layout name"
            className="h-8 rounded border border-tv-border bg-tv-bg px-2 text-sm text-tv-text outline-none focus:border-tv-text-muted"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-7 rounded px-3 text-xs text-tv-text-muted hover:bg-tv-panel-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-7 rounded bg-tv-text px-3 text-xs font-medium text-tv-bg disabled:opacity-40"
            >
              {confirm}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One row of the layouts list: name + "BTCUSDT.P, 5", star, delete. */
export function LayoutRow({
  layout,
  active,
  onOpen,
  onStar,
  onDelete,
  touch,
}: {
  layout: SavedLayout;
  active: boolean;
  onOpen: () => void;
  onStar: () => void;
  onDelete?: () => void;
  touch?: boolean;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      data-layout-id={layout.id}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      className={cn(
        "group flex cursor-pointer items-center gap-2 rounded px-2 text-left hover:bg-tv-panel-hover",
        touch ? "py-2.5" : "py-1.5",
        active && "bg-tv-panel-hover",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-xs text-tv-text">
          {layout.name}
          {active && <Check className="h-3 w-3 shrink-0" />}
        </div>
        <div className="truncate text-[11px] text-tv-text-muted">{layoutSummary(layout.state)}</div>
      </div>
      <button
        type="button"
        aria-label={layout.starred ? "Unstar layout" : "Star layout"}
        onClick={(e) => {
          e.stopPropagation();
          onStar();
        }}
        className={cn(
          "rounded p-1 hover:text-tv-text",
          layout.starred ? "text-yellow-400" : "text-tv-text-muted",
        )}
      >
        <Star className="h-3.5 w-3.5" fill={layout.starred ? "currentColor" : "none"} />
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label="Delete layout"
          disabled={active}
          title={active ? "Open another layout to delete this one" : "Delete layout"}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="rounded p-1 text-tv-text-muted hover:text-tv-red disabled:opacity-30 disabled:hover:text-tv-text-muted"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Starred first, then most recently opened; filtered by name or symbol. */
export function sortedLayouts(list: SavedLayout[], query = ""): SavedLayout[] {
  const q = query.trim().toLowerCase();
  return recentLayouts(list)
    .filter(
      (l) => !q || l.name.toLowerCase().includes(q) || layoutSummary(l.state).toLowerCase().includes(q),
    )
    .sort((a, b) => Number(!!b.starred) - Number(!!a.starred));
}

function OpenLayoutDialog({ onClose }: { onClose: () => void }) {
  const { savedLayouts, activeLayoutId } = useOpenLayout();
  const toggleStar = useChartStore((s) => s.toggleLayoutStar);
  const actions = useLayoutActions();
  const [query, setQuery] = useState("");
  const list = useMemo(() => sortedLayouts(savedLayouts, query), [savedLayouts, query]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm bg-tv-panel">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Open layout</DialogTitle>
        </DialogHeader>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          aria-label="Search layouts"
          className="h-8 rounded border border-tv-border bg-tv-bg px-2 text-sm text-tv-text outline-none focus:border-tv-text-muted"
        />
        <div className="max-h-[50vh] overflow-y-auto">
          {list.map((l) => (
            <LayoutRow
              key={l.id}
              layout={l}
              active={l.id === activeLayoutId}
              onOpen={() => {
                actions.open(l.id);
                onClose();
              }}
              onStar={() => toggleStar(l.id)}
              onDelete={() => void actions.remove(l.id)}
            />
          ))}
          {list.length === 0 && (
            <div className="py-6 text-center text-xs text-tv-text-muted">No layouts match</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Prompt = null | "create" | "rename" | "copy" | "icon";

/**
 * The header's layout control, after TradingView's: the open layout's name
 * with its save state under it, and a menu to save, rename, copy, create and
 * switch between named layouts.
 */
export function SavedLayoutMenu() {
  const { savedLayouts, activeLayoutId, autosave, open, dirty } = useOpenLayout();
  const saveLayout = useChartStore((s) => s.saveLayout);
  const setAutosave = useChartStore((s) => s.setLayoutAutosave);
  const renameLayout = useChartStore((s) => s.renameLayout);
  const toggleStar = useChartStore((s) => s.toggleLayoutStar);
  const ensureLayouts = useChartStore((s) => s.ensureLayouts);
  const actions = useLayoutActions();
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [openDialog, setOpenDialog] = useState(false);

  useEffect(() => {
    ensureLayouts();
  }, [ensureLayouts]);

  const recent = sortedLayouts(savedLayouts).slice(0, 6);
  const name = open?.name ?? "Layout";

  return (
    <>
      <div className="flex h-7 items-stretch rounded hover:bg-tv-panel-hover">
        <button
          type="button"
          onClick={() => saveLayout()}
          disabled={!dirty}
          aria-label="Save layout"
          title="Save layout (Ctrl+S)"
          className="flex items-center gap-1.5 px-2"
        >
          <span className="max-w-[140px] truncate text-xs text-tv-text" data-testid="layout-name">
            {name}
          </span>
          {/* One line: a dot marks unsaved changes; the word stays for screen
              readers (and the tests) only. */}
          <span
            aria-hidden
            className={cn("h-1.5 w-1.5 shrink-0 rounded-full bg-tv-yellow", !dirty && "invisible")}
          />
          <span className="sr-only" data-testid="layout-status">
            {dirty ? "Save" : "Saved"}
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Layout menu"
            className="flex items-center px-1 text-tv-text-muted hover:text-tv-text"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[230px] bg-tv-panel">
            <DropdownMenuItem onClick={() => saveLayout()} className="text-xs">
              <span className="flex-1">Save layout</span>
              <span className="text-[10px] text-tv-text-muted">Ctrl+S</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              closeOnClick={false}
              onClick={() => setAutosave(!autosave)}
              className="text-xs"
            >
              <span className="flex-1">Autosave</span>
              <span
                role="switch"
                aria-checked={autosave}
                aria-label="Autosave"
                className={cn(
                  "relative h-4 w-7 rounded-full transition-colors",
                  autosave ? "bg-tv-text" : "bg-tv-border",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-3 w-3 rounded-full bg-tv-panel transition-all",
                    autosave ? "left-3.5" : "left-0.5",
                  )}
                />
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setPrompt("copy")} className="text-xs">
              Make a copy…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setPrompt("rename")} className="text-xs">
              Rename…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setPrompt("icon")} className="text-xs">
              Change icon…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setPrompt("create")} className="text-xs">
              Create new layout…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-tv-text-muted">
              Recently used
            </DropdownMenuLabel>
            {recent.map((l) => (
              <DropdownMenuItem
                key={l.id}
                onClick={() => actions.open(l.id)}
                className={cn("text-xs", l.id === activeLayoutId && "bg-tv-panel-hover")}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{l.name}</div>
                  <div className="truncate text-[10px] text-tv-text-muted">{layoutSummary(l.state)}</div>
                </div>
                <span
                  role="button"
                  aria-label={l.starred ? "Unstar layout" : "Star layout"}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    toggleStar(l.id);
                  }}
                  className={cn("p-1", l.starred ? "text-yellow-400" : "text-tv-text-muted")}
                >
                  <Star className="h-3 w-3" fill={l.starred ? "currentColor" : "none"} />
                </span>
              </DropdownMenuItem>
            ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setOpenDialog(true)} className="text-xs">
              Open layout…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <LayoutQuickSwitch />

      {prompt === "create" && (
        <LayoutNameDialog
          title="Create new layout"
          initial="Untitled"
          confirm="Create"
          onSubmit={(n) => actions.create(n)}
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
          onSubmit={(n) => void actions.copy(n)}
          onClose={() => setPrompt(null)}
        />
      )}
      {prompt === "icon" && <LayoutIconDialog onClose={() => setPrompt(null)} />}
      {openDialog && <OpenLayoutDialog onClose={() => setOpenDialog(false)} />}
    </>
  );
}

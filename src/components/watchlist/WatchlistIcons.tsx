"use client";

import { cn } from "@/lib/utils";
import type { Watchlist } from "@/lib/store/chart-store";

/** Emoji offered for a list's quick-switch button. */
export const WATCHLIST_ICONS = [
  "💎", "💜", "📈", "📉", "🚀", "🔥", "⭐", "🟢",
  "🔴", "🟡", "🔵", "🟣", "💰", "🪙", "🏦", "🇺🇸",
  "⚡", "🎯", "👀", "🧠", "🛢️", "🥇", "🌍", "📊",
];

/** What a list's button shows: its emoji, or the first letter of its name. */
export function WatchlistGlyph({ list, className }: { list: Watchlist; className?: string }) {
  if (list.icon) return <span className={cn("leading-none", className)}>{list.icon}</span>;
  return (
    <span className={cn("font-semibold uppercase leading-none", className)}>
      {list.name.trim().charAt(0) || "?"}
    </span>
  );
}

/** One round button per list, the way TradingView switches watchlists. */
export function WatchlistQuickSwitch({
  lists,
  activeId,
  onSelect,
}: {
  lists: Watchlist[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  if (lists.length < 2) return null;
  return (
    <div
      className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-tv-border px-2 py-1.5"
      role="tablist"
      aria-label="Watchlists"
    >
      {lists.map((w) => {
        const on = w.id === activeId;
        return (
          <button
            key={w.id}
            role="tab"
            aria-selected={on}
            title={w.name}
            aria-label={w.name}
            onClick={() => onSelect(w.id)}
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[15px] transition-colors",
              on
                ? "bg-tv-panel-hover ring-1 ring-tv-blue"
                : "bg-tv-panel-hover/50 opacity-70 hover:bg-tv-panel-hover hover:opacity-100",
            )}
          >
            <WatchlistGlyph list={w} className={w.icon ? undefined : "text-xs text-tv-text"} />
          </button>
        );
      })}
    </div>
  );
}

/** Emoji grid; picking the current one again, or "None", clears it. */
export function WatchlistIconGrid({
  current,
  onPick,
}: {
  current?: string;
  onPick: (icon: string | undefined) => void;
}) {
  return (
    <div className="grid grid-cols-8 gap-1">
      {WATCHLIST_ICONS.map((icon) => (
        <button
          key={icon}
          onClick={() => onPick(icon === current ? undefined : icon)}
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-md text-lg hover:bg-tv-panel-hover",
            icon === current && "bg-tv-blue/20 ring-1 ring-tv-blue",
          )}
          aria-label={`Icon ${icon}`}
        >
          {icon}
        </button>
      ))}
      <button
        onClick={() => onPick(undefined)}
        className="col-span-8 mt-1 rounded-md py-1.5 text-xs text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
      >
        No icon (use first letter)
      </button>
    </div>
  );
}

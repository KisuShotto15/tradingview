"use client";

import { BookOpen, ChartCandlestick } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Where the trade journal lives. Under `/charts` on trades.kisushotto.com it is
 * the same origin's root; served on its own (charts.kisushotto.com) it is the
 * journal's subdomain.
 */
const JOURNAL_URL = process.env.NEXT_PUBLIC_BASE_PATH ? "/" : "https://trades.kisushotto.com/";

/**
 * Journal / Charts switch. The journal shows the same control, so the user can
 * go back and forth. Kept apart from the chart controls so it is not hit by
 * accident; the active side is inert.
 */
export function AppSwitch({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  // iconOnly: the desktop header, where width is scarce; each side keeps its
  // name as a tooltip and accessible label.
  const seg = cn(
    "flex h-6 items-center rounded text-xs font-medium",
    iconOnly ? "w-7 justify-center" : "gap-1.5 px-2",
  );
  return (
    <div
      role="group"
      aria-label="Switch between Journal and Charts"
      className={cn("flex items-center gap-0.5 rounded-md border border-tv-border bg-tv-bg p-0.5", className)}
    >
      <a
        href={JOURNAL_URL}
        aria-label={iconOnly ? "Journal" : undefined}
        title={iconOnly ? "Journal" : undefined}
        className={cn(seg, "text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text")}
      >
        <BookOpen className="h-3.5 w-3.5" />
        {!iconOnly && "Journal"}
      </a>
      <span
        aria-current="page"
        aria-label={iconOnly ? "Charts" : undefined}
        title={iconOnly ? "Charts" : undefined}
        className={cn(seg, "cursor-default bg-tv-blue/15 text-tv-blue")}
      >
        <ChartCandlestick className="h-3.5 w-3.5" />
        {!iconOnly && "Charts"}
      </span>
    </div>
  );
}

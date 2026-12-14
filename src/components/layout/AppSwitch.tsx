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
export function AppSwitch({ className }: { className?: string }) {
  const seg = "flex h-6 items-center gap-1.5 rounded px-2 text-xs font-medium";
  return (
    <div
      role="group"
      aria-label="Switch between Journal and Charts"
      className={cn("flex items-center gap-0.5 rounded-md border border-tv-border bg-tv-bg p-0.5", className)}
    >
      <a
        href={JOURNAL_URL}
        className={cn(seg, "text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text")}
      >
        <BookOpen className="h-3.5 w-3.5" />
        Journal
      </a>
      <span aria-current="page" className={cn(seg, "cursor-default bg-tv-blue/15 text-tv-blue")}>
        <ChartCandlestick className="h-3.5 w-3.5" />
        Charts
      </span>
    </div>
  );
}

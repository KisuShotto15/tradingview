/**
 * TradingView's default keyboard shortcuts for drawing tools and the price
 * scale, as Alt (Option on a Mac) + a letter.
 *
 * Matched on `KeyboardEvent.code`, the physical key, never on `key`: on a Mac
 * Option+F types "ƒ" and Option+T "†", so a match on `key` would never fire
 * there, and a keyboard layout that moves letters would move the shortcuts.
 *
 * Dependency-free (type imports only) and tested.
 */
import type { DrawingTool } from "@/lib/store/chart-store";

export type ShortcutAction =
  | { kind: "tool"; tool: DrawingTool }
  | { kind: "alert" }
  | { kind: "log" }
  | { kind: "percent" }
  | { kind: "invert" }
  | { kind: "watchlist" };

export interface Shortcut {
  /** `KeyboardEvent.code`, e.g. "KeyF". */
  code: string;
  shift?: boolean;
  action: ShortcutAction;
  description: string;
}

export const SHORTCUTS: Shortcut[] = [
  { code: "KeyT", action: { kind: "tool", tool: "trendline" }, description: "Trend line" },
  { code: "KeyH", action: { kind: "tool", tool: "hline" }, description: "Horizontal line" },
  { code: "KeyJ", action: { kind: "tool", tool: "hray" }, description: "Horizontal ray" },
  { code: "KeyV", action: { kind: "tool", tool: "vline" }, description: "Vertical line" },
  { code: "KeyF", action: { kind: "tool", tool: "fib-retracement" }, description: "Fib retracement" },
  { code: "KeyR", shift: true, action: { kind: "tool", tool: "rectangle" }, description: "Rectangle" },
  { code: "KeyA", action: { kind: "alert" }, description: "Add alert" },
  { code: "KeyL", action: { kind: "log" }, description: "Log scale" },
  { code: "KeyP", action: { kind: "percent" }, description: "Percent scale" },
  { code: "KeyI", action: { kind: "invert" }, description: "Invert scale" },
  { code: "KeyW", action: { kind: "watchlist" }, description: "Add symbol to watchlist" },
];

interface KeyLike {
  code: string;
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** The shortcut a key press triggers: Alt (+ Shift where listed) and nothing else. */
export function shortcutFor(e: KeyLike): ShortcutAction | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  const hit = SHORTCUTS.find((s) => s.code === e.code && !!s.shift === e.shiftKey);
  return hit ? hit.action : null;
}

/** "Alt + F" / "Alt + Shift + R" for a tool's tooltip, or undefined. */
export function toolShortcutLabel(tool: DrawingTool): string | undefined {
  const s = SHORTCUTS.find((x) => x.action.kind === "tool" && x.action.tool === tool);
  return s ? shortcutLabel(s) : undefined;
}

export function shortcutLabel(s: Shortcut): string {
  return ["Alt", s.shift ? "Shift" : null, s.code.replace(/^Key/, "")].filter(Boolean).join(" + ");
}

import type { ExitReason, Side } from "@/lib/strategy/vwap-reversion";

// Viewer's local zone, the same one the chart's time axis uses for intraday bars.
const DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

/** "Mar 3, 2025" in the viewer's local zone. */
export const fmtDate = (t: number) => DATE.format(new Date(t * 1000));
/** "14:35" in the viewer's local zone. */
export const fmtTime = (t: number) => TIME.format(new Date(t * 1000));
export const fmtDateTime = (t: number) => `${fmtDate(t)} ${fmtTime(t)}`;

export function fmtR(r: number, digits = 2): string {
  const s = Math.abs(r).toFixed(digits);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${s}R`;
}
export const fmtPct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const fmtUsd = (x: number) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}`;
export const rTone = (r: number) => (r > 0 ? "text-tv-green" : r < 0 ? "text-tv-red" : "text-tv-text-muted");

/** Band names as the trader reads them: "VWAP", "band 1", "band 2". */
export function levelName(level: string): string {
  if (level.toLowerCase() === "vwap") return "VWAP";
  if (!level) return "none";
  if (level === "2R") return "fixed 2R";
  if (level === "PDH") return "previous day high";
  if (level === "PDL") return "previous day low";
  const back = /^(High|Low) D-(\d+)$/.exec(level);
  if (back) return `${back[1].toLowerCase()} ${back[2]} days ago`;
  if (level === "Day high" || level === "Day low") return level.toLowerCase();
  const n = Math.abs(Number(level));
  return Number.isFinite(n) && n > 0 ? `band ${n}` : level;
}

export function reasonText(reason: ExitReason, side: Side): string {
  switch (reason) {
    case "stop":
      return "Stop hit";
    case "breakeven":
      return "Stop at break even, after reaching +1R";
    case "target":
      return "Target hit";
    case "reject":
      return "Touched the target and closed back (rejection)";
    case "lost_level":
      return side === "long"
        ? "Closed back below a band it had broken"
        : "Closed back above a band it had broken";
    case "band_reject":
      return side === "long"
        ? "Two bars in a row reached the next band above and closed below it"
        : "Two bars in a row reached the next band below and closed above it";
    case "time_limit":
      return "Closed at the time limit";
    case "above_vwap":
      return side === "long" ? "Closed above the VWAP in one move" : "Closed below the VWAP in one move";
    case "day_end":
      return "Closed at the end of the UTC day";
    case "data_end":
      return "Data ended";
  }
}

export const REASON_SHORT: Record<ExitReason, string> = {
  stop: "Stop",
  breakeven: "Break even",
  target: "Target",
  reject: "Rejection",
  lost_level: "Lost band",
  above_vwap: "Past VWAP",
  band_reject: "Band rejection",
  time_limit: "Time limit",
  day_end: "Day end",
  data_end: "Data end",
};


import type { Candle } from "@/lib/binance/types";

/**
 * Long replay history. The chart only loads ~1000 bars, which is three and a
 * half days of 5m: far too little to backtest on. These helpers page older bars
 * in and keep what the chart has to draw bounded.
 */

/** Hard ceiling so a 1m request cannot ask for hundreds of thousands of bars. */
export const MAX_HISTORY_BARS = 60_000;

/** The chart draws a window of the history, never all of it. */
export const REPLAY_CHUNK = 1000;
export const REPLAY_LOOKBACK_CHUNKS = 3;
/** While picking the start there is no playhead, so show the last stretch. */
export const PICK_WINDOW_BARS = 8000;

/**
 * First history index drawn for a given playhead. Moves in whole chunks so the
 * series is rebuilt once per `REPLAY_CHUNK` bars instead of on every step, and
 * always leaves at least `REPLAY_LOOKBACK_CHUNKS` chunks of context behind the
 * playhead for the indicators.
 */
export function replayWindowStart(cursor: number): number {
  return Math.max(0, (Math.floor(cursor / REPLAY_CHUNK) - REPLAY_LOOKBACK_CHUNKS) * REPLAY_CHUNK);
}

export function barsForDays(days: number, tfSeconds: number): number {
  if (!(days > 0) || !(tfSeconds > 0)) return 0;
  return Math.min(MAX_HISTORY_BARS, Math.ceil((days * 86400) / tfSeconds));
}

/**
 * Page back from `oldest` until `targetBars` older bars are collected or the
 * exchange has nothing older. Returns them ascending and free of duplicates, ready to
 * be put in front of what is already loaded.
 */
export async function loadHistory(opts: {
  fetchOlder: (beforeTimeSec: number) => Promise<Candle[]>;
  oldest: number;
  targetBars: number;
  isCancelled?: () => boolean;
  onProgress?: (collected: number) => void;
}): Promise<Candle[]> {
  const out: Candle[] = [];
  let before = opts.oldest;
  const maxPages = Math.ceil(opts.targetBars / 100) + 2; // guards a source that keeps answering
  for (let i = 0; i < maxPages && out.length < opts.targetBars; i++) {
    if (opts.isCancelled?.()) break;
    const page = (await opts.fetchOlder(before)).filter((c) => c.time < before);
    if (!page.length) break;
    page.sort((a, b) => a.time - b.time);
    out.unshift(...page);
    before = page[0].time;
    opts.onProgress?.(out.length);
  }
  const seen = new Set<number>();
  return out.filter((c) => (seen.has(c.time) ? false : (seen.add(c.time), true)));
}

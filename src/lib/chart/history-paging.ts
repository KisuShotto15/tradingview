/**
 * Loading older history as the chart is panned left, the way TradingView
 * does: one request of `PAGE_BARS` when the view comes within
 * `PAGE_TRIGGER_BARS` of the first bar, up to `MAX_HISTORY_BARS` in all.
 *
 * Dependency-free and pure; `PriceChart` does the fetching and drawing.
 */

/** Bars asked for per page (Binance spot and Bybit both cap a request at 1000). */
export const PAGE_BARS = 1000;
/** Start the next page when the left edge is this close to the first bar. */
export const PAGE_TRIGGER_BARS = 50;
/**
 * Most bars a chart will hold. Every study is recomputed over the whole array
 * on every kline, so the cap is what keeps a phone responsive.
 */
export const MAX_HISTORY_BARS = 5000;

interface Timed {
  time: number;
}

/** Whether the view's left edge asks for another page. */
export function shouldPage(rangeFrom: number, loaded: number, max = MAX_HISTORY_BARS): boolean {
  return Number.isFinite(rangeFrom) && loaded > 0 && loaded < max && rangeFrom < PAGE_TRIGGER_BARS;
}

/**
 * `older` placed before `current`, keeping only the bars that are really
 * older (the request's boundary bar can come back twice) and in time order.
 */
export function prependOlder<T extends Timed>(current: T[], older: T[]): T[] {
  if (current.length === 0) return older.slice();
  const first = current[0].time;
  const keep = older.filter((c) => c.time < first).sort((a, b) => a.time - b.time);
  return keep.length ? keep.concat(current) : current;
}

/**
 * A refetch of the latest bars, laid over the history already loaded.
 *
 * Every repair path refetches the newest 1000 bars and applies them as the
 * chart's whole array; once older pages are loaded that would throw them
 * away, and the chart would shrink back to 1000 bars under the user. So the
 * bars older than the refetch are kept — but only when the two arrays join
 * (the old one holds the refetch's first bar), never across a gap such as a
 * replay session from another day.
 */
export function keepOlderHistory<T extends Timed>(current: T[], fresh: T[]): T[] {
  if (fresh.length === 0 || current.length === 0) return fresh;
  const start = fresh[0].time;
  if (current[0].time >= start) return fresh;
  let lo = 0;
  let hi = current.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (current[mid].time < start) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= current.length || current[lo].time !== start) return fresh;
  return current.slice(0, lo).concat(fresh);
}

/**
 * Percent change against the UTC day's open.
 *
 * Binance and Bybit report a *rolling* 24h change, which is not what
 * TradingView shows for a crypto symbol: its daily change is measured from
 * the 00:00 UTC open and restarts at the day boundary. Watchlist rows use the
 * exchange's number only until the day's open has been fetched.
 */
export function pctFromOpen(price: number, open: number | undefined, fallback: number): number {
  if (!open || !Number.isFinite(open) || open <= 0 || !Number.isFinite(price)) return fallback;
  return ((price - open) / open) * 100;
}

/** Unix seconds of 00:00 UTC on the day containing `ms`. */
export function utcDayStartSec(ms: number): number {
  return Math.floor(ms / 86_400_000) * 86_400;
}

/** Milliseconds until the next 00:00 UTC. */
export function msToNextUtcDay(ms: number): number {
  return (utcDayStartSec(ms) + 86_400) * 1000 - ms;
}

/**
 * The open to measure against right now, or undefined when the opens on hand
 * belong to a UTC day that has already ended — measuring against yesterday's
 * open is what showed +1.3% where TradingView read +0.22%.
 */
export function openForNow(
  stamp: { day: number; opens: ReadonlyMap<string, number> },
  symbol: string,
  nowMs: number,
): number | undefined {
  return stamp.day === utcDayStartSec(nowMs) ? stamp.opens.get(symbol) : undefined;
}

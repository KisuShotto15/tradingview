import type { Candle } from "@/lib/binance/types";

/**
 * Candles as lightweight-charts needs them: strictly ascending times, one bar
 * per time, finite prices.
 *
 * The library checks the order only in its development build. In production
 * a duplicate or out-of-order time goes in silently and breaks its binary
 * search over the bars, and the next paint throws "Value is null" from inside
 * the render loop (seen once in `client_errors`, on a candlestick series). A
 * provider can hand back exactly that — Yahoo appends a live point that can
 * repeat the last bar's time, a paged exchange history can overlap — so every
 * fetch passes through here. A repeated time keeps the later bar, which is
 * the fresher one in every case above. Already-clean input (the usual case)
 * is returned as is, without copying.
 */
export function orderCandles(candles: Candle[]): Candle[] {
  let clean = true;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!isValid(c) || (i > 0 && c.time <= candles[i - 1].time)) {
      clean = false;
      break;
    }
  }
  if (clean) return candles;
  const byTime = new Map<number, Candle>();
  for (const c of candles) if (isValid(c)) byTime.set(c.time, c);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

function isValid(c: Candle): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close)
  );
}

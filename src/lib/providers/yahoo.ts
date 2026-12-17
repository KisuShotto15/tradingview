import type { Candle, Timeframe } from "@/lib/binance/types";

/** Fetch candles from our Yahoo Finance proxy route. */
export async function fetchYahooCandles(
  providerSymbol: string,
  interval: Timeframe,
  /** Optional short range ("1d" | "5d" | "1mo"); the route picks one by default. */
  range?: string,
): Promise<Candle[]> {
  const url =
    `/api/yahoo?symbol=${encodeURIComponent(providerSymbol)}&interval=${interval}` +
    (range ? `&range=${range}` : "");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`yahoo ${res.status}`);
  const data = (await res.json()) as { candles?: Candle[]; error?: string };
  if (data.error) throw new Error(data.error);
  return data.candles ?? [];
}

export interface YahooExtended {
  /** Last traded price, pre- and post-market included. */
  price: number;
  /** Previous regular-session close, what the daily change is measured against. */
  prevClose: number;
  /** Session the last price comes from. */
  session: "pre" | "regular" | "post";
}

/**
 * A listed stock or ETF trades before and after the regular session; Yahoo's
 * indices (`^GSPC`), futures (`ES=F`) and FX (`EURUSD=X`) have no such hours
 * on this endpoint and keep the daily-bar quote.
 */
export function hasExtendedHours(providerSymbol: string): boolean {
  return !/[\^=]/.test(providerSymbol);
}

/**
 * The latest price of the day, extended hours included, from today's 5m bars.
 * Without it a stock sat on yesterday's close through the whole pre-market
 * while QQQ was already 2% higher (2026-12-17). Null when Yahoo has no bars
 * for the day or leaves out the previous close, so callers fall back.
 */
export async function fetchYahooExtended(providerSymbol: string): Promise<YahooExtended | null> {
  const url =
    `/api/yahoo?symbol=${encodeURIComponent(providerSymbol)}` +
    `&interval=5m&range=1d&prepost=1`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`yahoo ${res.status}`);
  const data = (await res.json()) as {
    candles?: Candle[];
    prevClose?: number;
    session?: YahooExtended["session"];
    error?: string;
  };
  if (data.error) throw new Error(data.error);
  const last = data.candles?.[data.candles.length - 1];
  if (!last || !Number.isFinite(last.close) || !data.prevClose || !data.session) return null;
  return { price: last.close, prevClose: data.prevClose, session: data.session };
}

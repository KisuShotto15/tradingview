import type { Exchange } from "@/lib/binance/trading-types";

/**
 * Client-safe facts about the trading venues (no signing, no `node:crypto`),
 * shared by every component that names the connected exchange or decides
 * whether account state belongs on the charted symbol.
 */

export const EXCHANGES: Exchange[] = ["binance", "bybit", "bitget"];

export function exchangeLabel(ex: Exchange): string {
  return ex === "bybit" ? "Bybit" : ex === "bitget" ? "Bitget" : "Binance";
}

/**
 * Whether the account of `exchange` trades the chart of a symbol whose data
 * comes from `sourceKind` (see `resolveSource`). Binance and Bybit each have
 * their own charts. Bitget has no data source of its own here: its tickers
 * are Binance's (BTCUSDT, BTCUSDT.P), so a Bitget account trades and draws on
 * the plain Binance chart of the same symbol.
 */
export function sourceMatchesExchange(sourceKind: string, exchange: Exchange): boolean {
  if (exchange === "bitget") return sourceKind === "binance";
  return sourceKind === exchange;
}

/** Whether this venue's keys come with a passphrase (Bitget's third secret). */
export function needsPassphrase(ex: Exchange): boolean {
  return ex === "bitget";
}

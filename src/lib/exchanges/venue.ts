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
 * their own charts. Bitget has its own (`BITGET:BTCUSDT.P`), and its tickers
 * are also Binance's (BTCUSDT, BTCUSDT.P), so a Bitget account trades and
 * draws on either.
 */
export function sourceMatchesExchange(sourceKind: string, exchange: Exchange): boolean {
  if (exchange === "bitget") return sourceKind === "bitget" || sourceKind === "binance";
  return sourceKind === exchange;
}

/**
 * Whether the connected account's open positions and orders belong on the
 * chart of `symbol` (data from `sourceKind`). They live in the venue's USDT-M
 * futures, so they show only on that venue's own perpetual chart: Bitget's on
 * `BITGET:BTCUSDT.P`, Bybit's on `BYBIT:…`, Binance's on `BTCUSDT.P`. Never on a
 * spot chart, and never on another venue's chart of the same ticker, even where
 * `sourceMatchesExchange` lets that account place orders from it.
 */
export function accountShowsOnSymbol(sourceKind: string, symbol: string, exchange: Exchange): boolean {
  if (sourceKind !== exchange) return false;
  return exchange === "binance" ? /\.P$/i.test(symbol.trim()) : true;
}

/** Whether this venue's keys come with a passphrase (Bitget's third secret). */
export function needsPassphrase(ex: Exchange): boolean {
  return ex === "bitget";
}

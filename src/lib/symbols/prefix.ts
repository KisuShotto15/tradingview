/**
 * Exchange-qualified symbol prefixes (TradingView-style `EXCHANGE:TICKER`).
 *
 * A shared ticker like `SOLUSDT.P` exists on Binance, Bybit and Bitget. To let
 * the user pick which venue's chart to load, the Bybit variant is written
 * `BYBIT:SOLUSDT.P` and the Bitget one `BITGET:SOLUSDT.P`. This leaf module has
 * no imports so it can be used by both the low-level Binance helpers and the
 * higher-level source resolver without creating an import cycle.
 */

export const BYBIT_PREFIX = "BYBIT:";
export const BITGET_PREFIX = "BITGET:";

const PREFIXES = [BYBIT_PREFIX, BITGET_PREFIX];

/** Remove any `BYBIT:`/`BITGET:` prefix, returning the bare ticker (keeps the `.P`). */
export function stripExchangePrefix(s: string): string {
  const up = s.toUpperCase();
  for (const p of PREFIXES) if (up.startsWith(p)) return up.slice(p.length);
  return up;
}

/** True when the symbol explicitly targets Bybit via the `BYBIT:` prefix. */
export function hasBybitPrefix(s: string): boolean {
  return s.toUpperCase().startsWith(BYBIT_PREFIX);
}

/** True when the symbol explicitly targets Bitget via the `BITGET:` prefix. */
export function hasBitgetPrefix(s: string): boolean {
  return s.toUpperCase().startsWith(BITGET_PREFIX);
}

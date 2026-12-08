"use client";

import { useEffect } from "react";
import { fetchBitgetPerpSymbols } from "@/lib/bitget/public";
import { registerDynamicEntries } from "@/lib/symbols/catalog";
import { BITGET_PREFIX } from "@/lib/symbols/prefix";

let registered = false;

/**
 * Loads Bitget's USDT-M perp universe once per session and registers every
 * perp as a `BITGET:<ticker>` catalog entry, so search offers a Bitget
 * variant beside Binance's and Bybit's (`BITGET:SOLUSDT.P`), and Bitget-only
 * perps become selectable. Same shape as `useBybitSymbols`.
 */
export function useBitgetSymbols() {
  useEffect(() => {
    if (registered) return;
    registered = true;
    (async () => {
      try {
        const perps = await fetchBitgetPerpSymbols();
        registerDynamicEntries(
          perps.map((b) => ({
            ticker: `${BITGET_PREFIX}${b.ticker}`,
            providerSymbol: b.symbol,
            source: "bitget" as const,
            category: "Crypto" as const,
            description: `${b.baseCoin} / ${b.quoteCoin} Perpetual · Bitget`,
          })),
        );
      } catch {
        registered = false; // allow a retry on next mount
      }
    })();
  }, []);
}

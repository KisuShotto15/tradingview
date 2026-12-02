"use client";

import { useEffect } from "react";
import {
  finnhubPrevClose,
  fetchFinnhubQuotes,
  isFinnhubSymbol,
  pctFromPrevClose,
  subscribeFinnhubTrades,
} from "@/lib/finnhub/client";
import { useFinnhubStore } from "@/lib/finnhub/store";

interface Tick {
  symbol: string;
  close: number;
  pct: number;
}

/**
 * Live prices for the stocks in a watchlist, from Finnhub's trade stream.
 *
 * Without a key this does nothing and the rows keep their 30s Yahoo/REST
 * quote. With one, each stock's trades go through the watchlist's own batched
 * `applyTick`, so a busy ticker repaints at the same capped rate a Bybit row
 * does. The change is measured against the previous close the quote returned.
 */
export function useFinnhubWatch(symbols: string[], applyTick: (t: Tick) => void) {
  const key = useFinnhubStore((s) => s.key);
  const joined = symbols.join(",");

  useEffect(() => {
    if (!key) return;
    const stocks = joined.split(",").filter((s) => s && isFinnhubSymbol(s));
    if (stocks.length === 0) return;
    let cancelled = false;
    // Seed first (it also fills the previous-close cache the ticks need),
    // including right after the key is typed in, when the 30s poll has not
    // run yet.
    fetchFinnhubQuotes(stocks)
      .then((qs) => {
        if (cancelled) return;
        for (const q of qs) applyTick({ symbol: q.symbol, close: q.lastPrice, pct: q.priceChangePercent });
      })
      .catch(() => {});
    const unsubs = stocks.map((symbol) =>
      subscribeFinnhubTrades(symbol, (t) => {
        const pc = finnhubPrevClose(symbol);
        if (pc === undefined) return;
        applyTick({ symbol, close: t.price, pct: pctFromPrevClose(t.price, pc) });
      }),
    );
    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [key, joined, applyTick]);
}

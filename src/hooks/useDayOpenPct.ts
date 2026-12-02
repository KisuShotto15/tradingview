"use client";

import { useCallback, useEffect, useRef } from "react";
import { fetchCandles } from "@/lib/data/fetch";
import { msToNextUtcDay, pctFromOpen, utcDayStartSec } from "@/lib/data/day-pct";

interface Row {
  symbol: string;
  price: number;
  pct: number;
}

/**
 * Today's UTC open for each streamed symbol, so a watchlist can show the
 * change since 00:00 UTC (as TradingView does) rather than the exchange's
 * rolling 24h figure. Fetched once per symbol list and again after every UTC
 * midnight; rows already on screen are re-based as soon as the opens land.
 *
 * Returns `pctFor`, which the seed and tick handlers use in place of the
 * exchange's own percentage.
 */
export function useDayOpenPct(
  symbols: string[],
  setRows: (updater: (prev: Record<string, Row>) => Record<string, Row>) => void,
) {
  const opensRef = useRef<Map<string, number>>(new Map());
  const key = symbols.join(",");

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function load() {
      const day = utcDayStartSec(Date.now());
      const results = await Promise.allSettled(
        symbols.map(async (s) => {
          const c = await fetchCandles(s, "1d", 1);
          const last = c[c.length - 1];
          // A stale bar (no trade yet today) is not today's open.
          return last && last.time >= day ? ([s, last.open] as const) : null;
        }),
      );
      if (cancelled) return;
      const fresh = new Map<string, number>();
      for (const r of results) if (r.status === "fulfilled" && r.value) fresh.set(r.value[0], r.value[1]);
      opensRef.current = fresh;
      setRows((prev) => {
        const next: Record<string, Row> = {};
        for (const [sym, row] of Object.entries(prev)) {
          next[sym] = { ...row, pct: pctFromOpen(row.price, fresh.get(sym), row.pct) };
        }
        return next;
      });
    }

    function schedule() {
      timer = setTimeout(() => {
        opensRef.current = new Map();
        void load().then(() => {
          if (!cancelled) schedule();
        });
      }, msToNextUtcDay(Date.now()) + 3000);
    }

    if (symbols.length > 0) void load();
    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // `key` stands for the symbol list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setRows]);

  return useCallback(
    (symbol: string, price: number, exchangePct: number) =>
      pctFromOpen(price, opensRef.current.get(symbol), exchangePct),
    [],
  );
}

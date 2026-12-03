"use client";

import { useCallback, useEffect, useRef } from "react";
import { fetchCandles } from "@/lib/data/fetch";
import { msToNextUtcDay, openForNow, pctFromOpen, utcDayStartSec } from "@/lib/data/day-pct";

interface Row {
  symbol: string;
  price: number;
  pct: number;
}

/** How often the day is re-checked, and a missing open retried. */
const CHECK_MS = 30_000;

/**
 * Today's UTC open for each streamed symbol, so a watchlist can show the
 * change since 00:00 UTC (as TradingView does) rather than the exchange's
 * rolling 24h figure. Rows already on screen are re-based as soon as the
 * opens land.
 *
 * The opens are stamped with the UTC day they belong to, and that stamp is
 * re-checked every `CHECK_MS` and whenever the tab comes back — not left to
 * one timer armed for midnight. A timer that far out is not kept: a
 * background tab, a phone that suspended the app or a laptop that slept all
 * hold it back, and the rows went on measuring from *yesterday's* open
 * (+1.3% on BTC where TradingView read +0.22%) until the page was reloaded.
 * A symbol whose open could not be fetched is retried on the same check
 * instead of falling back to the rolling 24h figure for the rest of the day.
 *
 * Returns `pctFor`, which the seed and tick handlers use in place of the
 * exchange's own percentage.
 */
export function useDayOpenPct(
  symbols: string[],
  setRows: (updater: (prev: Record<string, Row>) => Record<string, Row>) => void,
) {
  const opensRef = useRef<{ day: number; opens: Map<string, number> }>({ day: 0, opens: new Map() });
  const key = symbols.join(",");

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    async function refresh() {
      if (inFlight || symbols.length === 0) return;
      const day = utcDayStartSec(Date.now());
      const current = opensRef.current;
      const sameDay = current.day === day;
      const missing = sameDay ? symbols.filter((s) => !current.opens.has(s)) : symbols;
      if (missing.length === 0) return;
      if (!sameDay) {
        // Yesterday's opens are wrong from this moment on: drop them now, so
        // the rows fall back to the exchange's figure for the second or two
        // the fetch takes rather than going on reading yesterday's change.
        opensRef.current = { day, opens: new Map() };
      }
      inFlight = true;
      try {
        const results = await Promise.allSettled(
          missing.map(async (s) => {
            const c = await fetchCandles(s, "1d", 1);
            const last = c[c.length - 1];
            // A stale bar (no trade yet today) is not today's open.
            return last && last.time >= day ? ([s, last.open] as const) : null;
          }),
        );
        if (cancelled || opensRef.current.day !== day) return;
        const opens = new Map(opensRef.current.opens);
        for (const r of results) if (r.status === "fulfilled" && r.value) opens.set(r.value[0], r.value[1]);
        opensRef.current = { day, opens };
        setRows((prev) => {
          const next: Record<string, Row> = {};
          for (const [sym, row] of Object.entries(prev)) {
            next[sym] = { ...row, pct: pctFromOpen(row.price, opens.get(sym), row.pct) };
          }
          return next;
        });
      } finally {
        inFlight = false;
      }
    }

    void refresh();
    const timer = setInterval(() => void refresh(), CHECK_MS);
    // Also right at midnight, for a tab that is in the foreground then.
    const midnight = setTimeout(() => void refresh(), msToNextUtcDay(Date.now()) + 2000);
    const onWake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
    };
    // `key` stands for the symbol list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setRows]);

  return useCallback((symbol: string, price: number, exchangePct: number) => {
    // Never against an open from a day that has already ended, even in the
    // moments before the check above notices the date changed.
    return pctFromOpen(price, openForNow(opensRef.current, symbol, Date.now()), exchangePct);
  }, []);
}

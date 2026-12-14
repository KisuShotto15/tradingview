"use client";

import { useEffect, useState } from "react";
import { fetchCandles } from "@/lib/data/fetch";
import type { KeyLevelSources } from "@/lib/indicators/keylevels";

/** 4h buckets: every key-level period (4H, day, week, month…) starts on one. */
const FOUR_H_MS = 4 * 3600 * 1000;
/** Refresh at least this often, so the current periods' highs and lows catch up. */
const MAX_AGE_MS = 15 * 60 * 1000;
const CHECK_MS = 30 * 1000;

/**
 * Daily, 4h and monthly candles for the key-levels indicator, fetched from the
 * symbol's own exchange. The chart's timeframe holds too little history on low
 * timeframes (1000 bars of 1m is ~16 hours), so levels built from it moved
 * with the timeframe. Refetched when a new 4h period starts — every daily,
 * weekly, monthly, quarterly and yearly boundary is also one — and every
 * 15 minutes. Returns undefined until the first fetch lands, or when it fails,
 * and the indicator then falls back to the chart's candles.
 */
export function useKeyLevelSources(symbol: string, enabled: boolean): KeyLevelSources | undefined {
  const [state, setState] = useState<{ symbol: string; sources: KeyLevelSources } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let inFlight = false;
    let lastBucket = -1;
    let lastAt = 0;

    async function load() {
      const now = Date.now();
      const bucket = Math.floor(now / FOUR_H_MS);
      if (inFlight || (bucket === lastBucket && now - lastAt < MAX_AGE_MS)) return;
      inFlight = true;
      try {
        // 26 months: the current and the previous year in full. 20 days: the
        // previous week and this week's Monday. 3 bars of 4h: previous + current.
        const [daily, fourHour, monthly] = await Promise.allSettled([
          fetchCandles(symbol, "1d", 20),
          fetchCandles(symbol, "4h", 3),
          fetchCandles(symbol, "1M", 26),
        ]);
        if (cancelled) return;
        const pick = (r: PromiseSettledResult<Awaited<ReturnType<typeof fetchCandles>>>) =>
          r.status === "fulfilled" && r.value.length > 0 ? r.value : undefined;
        const sources: KeyLevelSources = {
          daily: pick(daily),
          fourHour: pick(fourHour),
          monthly: pick(monthly),
        };
        lastBucket = bucket;
        // A failed fetch is retried in 2 minutes rather than 15.
        const allOk = [daily, fourHour, monthly].every((r) => r.status === "fulfilled");
        lastAt = allOk ? now : now - MAX_AGE_MS + 2 * 60 * 1000;
        setState({ symbol, sources });
      } finally {
        inFlight = false;
      }
    }

    void load();
    const id = setInterval(() => void load(), CHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [symbol, enabled]);

  // Never hand one symbol's levels to another while the new fetch is in flight.
  return enabled && state?.symbol === symbol ? state.sources : undefined;
}

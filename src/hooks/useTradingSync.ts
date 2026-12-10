"use client";

import { useEffect, useRef } from "react";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { useToastStore } from "@/lib/alerts/toast-store";
import { formatPrice } from "@/lib/format";
import type { Position } from "@/lib/binance/trading-types";

/**
 * Global trading sync. Keeps positions / orders / balance fresh while a journal
 * token is stored, independent of whether any trading panel is open — so the
 * chart's EP / SL / TP / liquidation lines always reflect the live account.
 *
 * This is the **only** account poll in the app: `PositionsPanel`, `TradeScreen`
 * and `OrderPanel` render whatever this last wrote. Don't add a second
 * interval elsewhere.
 *
 * Each tick is one `GET /exec/status` to the journal's Worker, straight from
 * the browser (no Vercel Function). The gateway answers it from a context it
 * caches for up to a minute, so polling faster than the journal's own terminal
 * (20s while something is live, 60s otherwise) would only re-read the same
 * snapshot. The exception is a resting entry order: a fill should show on the
 * chart, so while one is working the poll asks for a fresh read. The loop
 * pauses while the tab is hidden and refreshes on return.
 */

const POLL_ACTIVE_MS = 20_000;
const POLL_IDLE_MS = 60_000;

function positionKey(p: Position): string {
  return `${p.symbol}#${p.side}`;
}

function openPositions(list: Position[]): Map<string, Position> {
  return new Map(list.filter((p) => p.positionAmt !== 0).map((p) => [positionKey(p), p]));
}

export function useTradingSync() {
  const hasToken = useTradingStore((s) => s.hasToken);
  const exchange = useTradingStore((s) => s.exchange);
  const symbol = useChartStore((s) => s.symbol);

  // The token lives in localStorage, outside the store: read it once mounted
  // (never during render, which also runs on the server).
  useEffect(() => {
    useTradingStore.getState().refreshToken();
  }, []);

  /** False until the first snapshot lands, so pre-existing positions don't
   *  announce themselves as fresh fills on load or after switching accounts. */
  const seededRef = useRef(false);
  useEffect(() => {
    seededRef.current = false;
  }, [hasToken, exchange]);

  useEffect(() => {
    if (!hasToken) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function activity(): "orders" | "positions" | null {
      const s = useTradingStore.getState();
      if (s.orders.length) return "orders";
      if (s.allPositions.some((p) => p.positionAmt !== 0)) return "positions";
      return null;
    }

    async function refresh(fresh: boolean) {
      await useTradingStore.getState().syncAccount(symbol, fresh);
      if (!cancelled) seededRef.current = true;
    }

    function schedule() {
      if (cancelled || document.hidden) return;
      const live = activity();
      timer = setTimeout(async () => {
        timer = null;
        await refresh(live === "orders");
        schedule();
      }, live ? POLL_ACTIVE_MS : POLL_IDLE_MS);
    }

    function stop() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function onVisibilityChange() {
      stop();
      if (!document.hidden) void refresh(false).then(schedule);
    }

    void refresh(false).then(schedule);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [hasToken, exchange, symbol]);

  // Announce fills by diffing consecutive position snapshots. Without a signed
  // user-data socket this is the reliable signal: the exchange has already
  // averaged the entry price for us, so a size change IS a fill.
  useEffect(() => {
    return useTradingStore.subscribe((state, prev) => {
      if (state.allPositions === prev.allPositions) return;
      if (!seededRef.current) return;

      const before = openPositions(prev.allPositions);
      const after = openPositions(state.allPositions);
      const toast = useToastStore.getState().push;

      for (const [key, pos] of after) {
        const wasOpen = before.get(key);
        const side = pos.positionAmt > 0 ? "Long" : "Short";
        const size = Math.abs(pos.positionAmt);
        if (!wasOpen) {
          toast({
            variant: "info",
            title: "Order filled",
            message: `${side} ${size} ${pos.symbol} @ ${formatPrice(pos.entryPrice)}`,
          });
        } else if (Math.abs(pos.positionAmt) > Math.abs(wasOpen.positionAmt) + 1e-12) {
          // Added to an existing position — the entry price is now an average.
          toast({
            variant: "info",
            title: "Order filled — position increased",
            message: `${side} ${size} ${pos.symbol} · avg entry ${formatPrice(pos.entryPrice)}`,
          });
        }
      }

      for (const [key, pos] of before) {
        if (!after.has(key)) {
          toast({
            variant: "info",
            title: "Position closed",
            message: `${pos.symbol}`,
          });
        }
      }
    });
  }, []);
}

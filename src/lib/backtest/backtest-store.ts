"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Candle } from "@/lib/binance/types";
import {
  advance,
  closeManual,
  entryTypeFor,
  openPosition,
  stepWorking,
  validateOrder,
  type ClosedTrade,
  type CostModel,
  type Position,
  type Side,
  type WorkingOrder,
} from "./engine";

/** Cost settings are kept as percentages in the UI (0.06 = 0.06 %). */
export interface BacktestSettings {
  takerPct: number;
  makerPct: number;
  slippagePct: number;
  riskUsd: number;
}

// Bitget USDT-M futures base rates; editable because VIP tiers and promos change them.
export const DEFAULT_SETTINGS: BacktestSettings = {
  takerPct: 0.06,
  makerPct: 0.02,
  slippagePct: 0.01,
  riskUsd: 10,
};

export const costModel = (s: BacktestSettings): CostModel => ({
  takerFee: s.takerPct / 100,
  makerFee: s.makerPct / 100,
  slippage: s.slippagePct / 100,
});

export interface OpenMeta {
  id: string;
  reasoning: string;
  confluences: string[];
  symbol: string;
  timeframe: string;
  costs: CostModel;
}

/**
 * The order being set up on the chart, before it is placed. Entry, stop and
 * target are dragged on the chart; while `market` is set the entry follows the
 * last revealed close, and dragging it turns the order into a limit or stop.
 */
export interface Draft {
  side: Side;
  market: boolean;
  entry: number;
  sl: number;
  tp: number | null;
  reasoning: string;
  confluences: string[];
}

export type Level = "entry" | "sl" | "tp";

/**
 * Default stop distance for a new draft: 1.5x the average range of the last
 * 14 revealed candles, so the box opens at a size that fits the chart instead
 * of a fixed number that is huge on one symbol and invisible on another.
 */
export function defaultStopDistance(candles: readonly Candle[], cursor: number): number {
  const from = Math.max(0, cursor - 13);
  let sum = 0;
  let n = 0;
  for (let i = from; i <= cursor && i < candles.length; i++) {
    sum += candles[i].high - candles[i].low;
    n++;
  }
  const avg = n ? sum / n : 0;
  const close = candles[cursor]?.close ?? 0;
  return avg > 0 ? avg * 1.5 : close * 0.005;
}

export interface PendingReview {
  trade: ClosedTrade;
  meta: OpenMeta;
}

interface BacktestState {
  settings: BacktestSettings;
  candles: Candle[];
  /** Index of the last candle already examined for the open position. */
  processed: number;
  position: Position | null;
  /** A limit/stop entry waiting for the price. */
  working: WorkingOrder | null;
  meta: OpenMeta | null;
  pending: PendingReview | null;
  draft: Draft | null;
  /** Why the last placement was refused, shown by the panel. */
  lastError: string | null;

  setSettings: (patch: Partial<BacktestSettings>) => void;
  /** The chart hands over the full candle array when replay starts. */
  setCandles: (c: Candle[]) => void;
  open: (a: {
    side: Side;
    sl: number;
    tp: number | null;
    reasoning: string;
    confluences: string[];
    cursor: number;
    symbol: string;
    timeframe: string;
  }) => string | null;
  /** Start setting up an order on the chart at the playhead. */
  startDraft: (side: Side, cursor: number) => void;
  updateDraft: (patch: Partial<Omit<Draft, "side">>) => void;
  cancelDraft: () => void;
  /** Place the draft: a market entry opens now, any other waits as a working order. */
  placeDraft: (a: { cursor: number; symbol: string; timeframe: string }) => string | null;
  /** Drag a level of whatever is on the chart: the draft, the working order or the position. */
  moveLevel: (level: Level, price: number | null) => void;
  cancelWorking: () => void;
  /** Replay moved: examine the candles revealed since the last call. */
  onCursor: (cursor: number) => void;
  closeNow: (cursor: number) => void;
  clearPending: () => void;
  /** Replay ended: a position that is still open is dropped, never settled. */
  reset: () => void;
}

export const useBacktestStore = create<BacktestState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      candles: [],
      processed: -1,
      position: null,
      working: null,
      meta: null,
      pending: null,
      draft: null,
      lastError: null,

      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      setCandles: (candles) => set({ candles }),

      open: ({ side, sl, tp, reasoning, confluences, cursor, symbol, timeframe }) => {
        const s = get();
        if (s.position || s.working) return "A position is already open";
        if (s.pending) return "Review the last trade first";
        const bar = s.candles[cursor];
        if (!bar) return "No candle at the playhead";
        const costs = costModel(s.settings);
        const input = { side, price: bar.close, time: bar.time, sl, tp, riskUsd: s.settings.riskUsd };
        const err = validateOrder(input);
        if (err) return err;
        set({
          position: openPosition(input, costs),
          processed: cursor,
          meta: {
            id: `bt:${crypto.randomUUID()}`,
            reasoning: reasoning.trim(),
            confluences,
            symbol,
            timeframe,
            costs,
          },
        });
        return null;
      },

      startDraft: (side, cursor) => {
        const s = get();
        const bar = s.candles[cursor];
        if (!bar || s.position || s.working || s.pending) return;
        const d = defaultStopDistance(s.candles, cursor);
        const k = side === "long" ? 1 : -1;
        set({
          draft: {
            side,
            market: true,
            entry: bar.close,
            sl: bar.close - k * d,
            tp: bar.close + k * 2 * d,
            reasoning: s.draft?.reasoning ?? "",
            confluences: s.draft?.confluences ?? [],
          },
        });
      },

      updateDraft: (patch) => set((s) => (s.draft ? { draft: { ...s.draft, ...patch }, lastError: null } : {})),
      cancelDraft: () => set({ draft: null, lastError: null }),

      placeDraft: ({ cursor, symbol, timeframe }) => {
        const s = get();
        const fail = (e: string) => {
          set({ lastError: e });
          return e;
        };
        const d = s.draft;
        if (!d) return fail("Nothing to place");
        if (s.position || s.working) return fail("A position is already open");
        if (s.pending) return fail("Review the last trade first");
        const bar = s.candles[cursor];
        if (!bar) return fail("No candle at the playhead");
        const entry = d.market ? bar.close : d.entry;
        const type = entryTypeFor(d.side, entry, bar.close);
        const costs = costModel(s.settings);
        const input = { side: d.side, price: entry, time: bar.time, sl: d.sl, tp: d.tp, riskUsd: s.settings.riskUsd };
        const err = validateOrder(input);
        if (err) return fail(err);
        const meta: OpenMeta = {
          id: `bt:${crypto.randomUUID()}`,
          reasoning: d.reasoning.trim(),
          confluences: d.confluences,
          symbol,
          timeframe,
          costs,
        };
        if (type === "market") {
          set({ position: openPosition(input, costs), processed: cursor, meta, draft: null, lastError: null });
        } else {
          set({ working: { ...input, type }, processed: cursor, meta, draft: null, lastError: null });
        }
        return null;
      },

      moveLevel: (level, price) => {
        const s = get();
        if (price != null && !(price > 0)) return;
        if (s.draft) {
          if (level === "entry" && price != null) set({ draft: { ...s.draft, entry: price, market: false } });
          else if (level === "sl" && price != null) set({ draft: { ...s.draft, sl: price } });
          else if (level === "tp") set({ draft: { ...s.draft, tp: price } });
        } else if (s.working) {
          if (level === "entry" && price != null) set({ working: { ...s.working, price } });
          else if (level === "sl" && price != null) set({ working: { ...s.working, sl: price } });
          else if (level === "tp") set({ working: { ...s.working, tp: price } });
        } else if (s.position) {
          // The risk the trade was sized on stays its R: moving the stop later
          // (to breakeven, say) does not change what one R was.
          if (level === "sl" && price != null) set({ position: { ...s.position, sl: price } });
          else if (level === "tp") set({ position: { ...s.position, tp: price } });
        }
      },

      cancelWorking: () => set({ working: null, meta: null, processed: -1 }),

      onCursor: (cursor) => {
        let s = get();
        if (!s.meta || cursor <= s.processed) return;
        if (s.working) {
          const w = s.working;
          for (let i = s.processed + 1; i <= cursor && i < s.candles.length; i++) {
            const step = stepWorking(w, s.candles[i], s.meta.costs);
            if (step.kind === "none") continue;
            if (step.kind === "closed") {
              set({ working: null, pending: { trade: step.trade, meta: s.meta }, meta: null, processed: -1 });
              return;
            }
            set({ working: null, position: step.position, processed: i });
            break;
          }
          s = get();
          if (s.working) {
            set({ processed: cursor });
            return;
          }
        }
        if (!s.position || !s.meta || cursor <= s.processed) return;
        const trade = advance(s.position, s.candles, s.processed + 1, cursor, s.meta.costs);
        if (trade) {
          set({ position: null, pending: { trade, meta: s.meta }, meta: null, processed: -1 });
        } else {
          set({ processed: cursor, position: { ...s.position } });
        }
      },

      closeNow: (cursor) => {
        const s = get();
        const bar = s.candles[cursor];
        if (!s.position || !s.meta || !bar) return;
        const trade = closeManual(s.position, bar.close, bar.time, s.meta.costs);
        set({ position: null, pending: { trade, meta: s.meta }, meta: null, processed: -1 });
      },

      clearPending: () => set({ pending: null }),
      reset: () => set({ position: null, working: null, draft: null, meta: null, processed: -1 }),
    }),
    {
      name: "kc-backtest-settings",
      partialize: (s) => ({ settings: s.settings }),
      // Deep-merge so a setting added later does not arrive as undefined.
      merge: (persisted, current) => ({
        ...current,
        settings: { ...DEFAULT_SETTINGS, ...((persisted as { settings?: Partial<BacktestSettings> })?.settings ?? {}) },
      }),
    },
  ),
);

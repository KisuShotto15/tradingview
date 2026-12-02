"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Candle } from "@/lib/binance/types";
import { entryContext, type EntryContext } from "./context";
import {
  advance,
  closeManual,
  openPosition,
  validateOrder,
  type ClosedTrade,
  type CostModel,
  type Position,
  type Side,
} from "./engine";

/** Cost settings are kept as percentages in the UI (0.06 = 0.06 %). */
export interface BacktestSettings {
  takerPct: number;
  makerPct: number;
  slippagePct: number;
  riskUsd: number;
  /** How far back replay loads candles. */
  historyDays: number;
}

// Bitget USDT-M futures base rates; editable because VIP tiers and promos change them.
export const DEFAULT_SETTINGS: BacktestSettings = {
  takerPct: 0.06,
  makerPct: 0.02,
  slippagePct: 0.01,
  riskUsd: 10,
  historyDays: 30,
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
  /** Chart readings at the entry candle (recorded, not used to decide). */
  context: EntryContext | null;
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
  meta: OpenMeta | null;
  pending: PendingReview | null;
  /** Older candles being paged in for replay. Picking a start waits for it. */
  history: { loading: boolean; loaded: number; target: number };

  setSettings: (patch: Partial<BacktestSettings>) => void;
  /** The chart hands over the full candle array when replay starts. */
  setCandles: (c: Candle[]) => void;
  setHistory: (h: Partial<{ loading: boolean; loaded: number; target: number }>) => void;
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
      meta: null,
      pending: null,
      history: { loading: false, loaded: 0, target: 0 },

      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      setCandles: (candles) => set({ candles }),
      setHistory: (h) => set((s) => ({ history: { ...s.history, ...h } })),

      open: ({ side, sl, tp, reasoning, confluences, cursor, symbol, timeframe }) => {
        const s = get();
        if (s.position) return "A position is already open";
        if (s.pending) return "Review the last trade first";
        if (reasoning.trim().length < 10) return "Write why you are entering (at least 10 characters)";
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
            context: entryContext(s.candles, cursor),
          },
        });
        return null;
      },

      onCursor: (cursor) => {
        const s = get();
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
      reset: () => set({ position: null, meta: null, processed: -1 }),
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

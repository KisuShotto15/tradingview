"use client";

import { create } from "zustand";
import { withBase } from "@/lib/base-path";
import { REPORT_PATH, type StrategyReport } from "./report";
import type { Trade } from "./vwap-reversion";

export type Sample = "all" | "in" | "out";

/** A trade the chart has been asked to show; consumed by PriceChart. */
export interface PendingJump {
  symbol: string;
  trade: Trade;
  nonce: number;
}

interface StrategyState {
  report: StrategyReport | null;
  loading: boolean;
  error: string | null;
  variantKey: string;
  sample: Sample;
  /** Price and signal labels on the chart; the lines and boxes stay either way. */
  labels: boolean;
  /** Trade selected in the list (and drawn on the chart). */
  selectedId: number | null;
  jump: PendingJump | null;
  load: () => Promise<void>;
  setVariant: (key: string) => void;
  setSample: (s: Sample) => void;
  toggleLabels: () => void;
  /** Select a trade and ask the chart to open its day. */
  show: (trade: Trade) => void;
  clearJump: () => void;
  /** Stop drawing the selected trade. */
  clearSelection: () => void;
}

let nonce = 0;

export const useStrategyStore = create<StrategyState>((set, get) => ({
  report: null,
  loading: false,
  error: null,
  variantKey: "dynamic",
  sample: "all",
  labels: true,
  selectedId: null,
  jump: null,
  load: async () => {
    if (get().report || get().loading) return;
    set({ loading: true, error: null });
    try {
      const res = await fetch(withBase(REPORT_PATH), { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const report = (await res.json()) as StrategyReport;
      set({ report, loading: false });
    } catch (e) {
      console.error("Strategy report failed to load:", e);
      set({ loading: false, error: "Could not load the backtest report" });
    }
  },
  setVariant: (variantKey) => set({ variantKey, selectedId: null }),
  setSample: (sample) => set({ sample }),
  toggleLabels: () => set({ labels: !get().labels }),
  show: (trade) => {
    const symbol = get().report?.data.symbol ?? "BITGET:BTCUSDT.P";
    set({ selectedId: trade.id, jump: { symbol, trade, nonce: ++nonce } });
  },
  clearJump: () => set({ jump: null }),
  clearSelection: () => set({ selectedId: null, jump: null }),
}));

/** The trades of the chosen variant and sample. */
export function sampleTrades(trades: Trade[], cut: number, sample: Sample): Trade[] {
  if (sample === "all") return trades;
  return trades.filter((t) => (sample === "in" ? t.entryTime < cut : t.entryTime >= cut));
}

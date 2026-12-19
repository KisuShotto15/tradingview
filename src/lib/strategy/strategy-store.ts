"use client";

import { create } from "zustand";
import { withBase } from "@/lib/base-path";
import { findVariant, REPORT_PATH, type StrategyReport } from "./report";
import type { Trade } from "./vwap-reversion";

export type Sample = "all" | "in" | "out";
/** Trade list filters: result or side, and the kind of entry. */
export type TradeFilter = "all" | "win" | "loss" | "long" | "short";
export type KindFilter = "any" | "reversion" | "band_jump" | "vwap_break" | "amd" | "pdn" | "pdr" | "pdb";
/** Trade list order by entry time. */
export type TradeOrder = "newest" | "oldest";

const ORDER_KEY = "strategy.tradeOrder";
function savedOrder(): TradeOrder {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(ORDER_KEY) === "oldest" ? "oldest" : "newest";
  } catch {
    return "newest";
  }
}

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
  /** The trade list's filters; the chart's previous/next buttons follow them too. */
  filter: TradeFilter;
  kind: KindFilter;
  /** The list's order, kept between visits; the chart's previous/next buttons step through it the same way. */
  order: TradeOrder;
  /** Trade selected in the list (and drawn on the chart). */
  selectedId: number | null;
  jump: PendingJump | null;
  load: () => Promise<void>;
  setVariant: (key: string) => void;
  setSample: (s: Sample) => void;
  setFilter: (f: TradeFilter) => void;
  setKind: (k: KindFilter) => void;
  setOrder: (o: TradeOrder) => void;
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
  variantKey: "current",
  sample: "all",
  labels: true,
  filter: "all",
  kind: "any",
  order: savedOrder(),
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
  setFilter: (filter) => set({ filter }),
  setKind: (kind) => set({ kind }),
  setOrder: (order) => {
    try {
      window.localStorage.setItem(ORDER_KEY, order);
    } catch {
      /* private mode: the order just isn't kept */
    }
    set({ order });
  },
  toggleLabels: () => set({ labels: !get().labels }),
  show: (trade) => {
    const r = get().report;
    const symbol = (r && findVariant(r, get().variantKey).symbol) ?? r?.data.symbol ?? "BITGET:BTCUSDT.P";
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

/** The trades the list shows, in its order: sample, kind of entry, and result or side. */
export function filteredTrades(trades: Trade[], cut: number, sample: Sample, kind: KindFilter, filter: TradeFilter, order: TradeOrder = "oldest"): Trade[] {
  const list = sampleTrades(trades, cut, sample).filter(
    (t) =>
      (kind === "any" || (t.entryKind ?? "reversion") === kind) &&
      (filter === "win" ? t.r > 0 : filter === "loss" ? t.r <= 0 : filter === "all" ? true : t.side === filter),
  );
  return order === "newest" ? list.reverse() : list;
}

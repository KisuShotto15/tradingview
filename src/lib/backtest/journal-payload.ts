import type { ClosedTrade } from "./engine";
import type { CostModel } from "./engine";
import type { EntryContext } from "./context";

/**
 * Ids are the journal's own vocabulary (trade-journal/strategy-defs.js). The
 * journal stores the ids and renders the labels, so these must stay in step with it.
 */
export const BT_CONFLUENCES: [string, string][] = [
  ["desv_2_3", "Price at 2nd/3rd deviation"],
  ["rsi_reentrada", "RSI(6) at extreme and re-entry"],
  ["estoc_extremo", "Stochastic RSI at extreme"],
  ["swipe_reclaim", "Swipe and reclaim of a prior low/high"],
  ["nivel_previo", "Confluence with a prior low/high"],
  ["confirm_2_velas", "Waited 2 × 5m confirmation candles"],
  ["tendencia_dia", "With the day's trend"],
  ["expansion_15", "Band expansion of at least 1.5 %"],
  ["volatilidad", "There was volatility"],
  ["apertura_cierre", "Near the US open/close"],
];

export const BT_ERRORS: [string, string][] = [
  ["entrada_anticipada", "Entered before the confirmation candle"],
  ["sin_confluencias", "Entered without all confluences"],
  ["sin_volatilidad", "Traded without volatility"],
  ["fuera_ventana", "Traded outside the window"],
  ["dia_noticias", "Traded on a news day"],
  ["fin_de_semana", "Traded on a weekend"],
  ["operar_por_operar", "Traded for the sake of trading"],
  ["revancha", "Revenge trade"],
  ["no_respete_sl_tp", "Did not respect SL/TP"],
  ["mas_24h", "Held more than 24 h"],
  ["tamano", "Size or risk above the limit"],
];

export interface BacktestMeta {
  id: string;
  symbol: string;
  timeframe: string;
  reasoning: string;
  confluences: string[];
  errors: string[];
  reviewNotes: string;
  costs: CostModel;
  ruleset?: string;
  context?: EntryContext | null;
}

/**
 * How far the exit ended behind the stop, in USDT (positive = worse). Same
 * definition the journal uses for real trades: only an exit worse than the stop
 * counts, so a take-profit or a manual close inside the stop reports 0.
 */
export function exitSlippage(t: ClosedTrade): number {
  const adverse = t.side === "long" ? t.sl - t.exit : t.exit - t.sl;
  return t.reason === "sl" ? Math.max(0, adverse) * t.size : 0;
}

/** Body for the journal's POST /trades. `pnl` is net and `fees` positive, as there. */
export function toJournalTrade(t: ClosedTrade, m: BacktestMeta) {
  return {
    id: m.id,
    symbol: m.symbol.toUpperCase(),
    category: "linear",
    side: t.side,
    entry_price: t.entry,
    exit_price: t.exit,
    size: t.size,
    pnl: t.pnl,
    fees: t.fees,
    funding: 0,
    entry_time: t.entryTime,
    exit_time: t.exitTime,
    stop_price: t.sl,
    risk_usd: t.riskUsd,
    planned_entry: t.plannedEntry,
    exit_slippage: exitSlippage(t),
    exchange: "bitget",
    exec_type: "backtest",
    source: "backtest",
    ruleset: m.ruleset ?? "vwap-v1",
    strategy_tag: "VWAP",
    notes: m.reasoning,
    review_notes: m.reviewNotes || null,
    confluences: m.confluences,
    errors: m.errors,
    signal: {
      // same keys the journal's own ticket stores, so its band / VWAP-side / band-width
      // breakdowns work on backtests too
      ...(m.context ?? {}),
      timeframe: m.timeframe,
      exit_reason: t.reason,
      bars_held: t.barsHeld,
      tp_price: t.tp,
      cost_model: m.costs,
    },
  };
}

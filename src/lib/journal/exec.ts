/**
 * Execution through the trade journal's gateway (`/exec/*`).
 *
 * Every order this app sends goes here, not to an exchange: the gateway holds
 * the keys, sizes the position from the account's risk budget, checks every
 * rule and refuses what breaks one, and its guardian watches the result. This
 * module only carries requests and maps what comes back onto the shapes the
 * chart and the panels already draw (`Position`, `Order`, `AssetBalance`).
 *
 * The mappers are pure and tested (`exec.test.ts`); the request helpers are
 * thin wrappers over `journalFetch` / `journalPost`.
 */

import type { AssetBalance, Order, Position } from "@/lib/binance/trading-types";
import { journalFetch, journalPost } from "./client";

/* ── Payload shapes (only the fields read here) ─────────────────────────── */

export type ExecSide = "long" | "short";
export type ExecStrategy = "vwap" | "swing";

export interface ExecPosition {
  exchange: string;
  market: string;
  symbol: string;
  side: ExecSide;
  size: number;
  entry: number;
  mark: number;
  upnl: number;
  liq: number | null;
  leverage: number | null;
  notional: number;
  stop: number | null;
  stop_unknown?: boolean;
  tp: number | null;
  opened_at?: number | null;
}

export interface ExecOpenOrder {
  exchange: string;
  market: string;
  symbol: string;
  reduce: boolean;
  /** The side of the position the order opens (or closes, when `reduce`). */
  side: ExecSide;
  qty: number;
  price: number;
  cid: string | null;
  order_id: string;
  ts: number | null;
  /** The ledger's pending trade, when the order was placed through the gateway. */
  trade_id?: string | null;
}

export interface ExecAccountEquity {
  futures_equity?: number;
  futures_available?: number;
  spot_value?: number;
  total?: number;
}

export interface ExecAccount {
  exchange: string;
  env?: string;
  mode?: string;
  dry_run?: number | boolean;
  enabled?: number | boolean;
  last_error?: string | null;
  profile: ExecStrategy;
  equity: ExecAccountEquity | null;
}

export interface ExecGates {
  ok: boolean;
  blocks?: Array<{ code?: string; msg?: string }>;
  risk_usd?: number;
  risk_pct?: number;
  base_equity?: number;
}

export interface ExecOpenTrade {
  id: string;
  exchange: string;
  market: string;
  symbol: string;
  side: ExecSide;
  status: string;
  stop: number | null;
  tp: number | null;
  entry: number | null;
  client_id?: string | null;
}

export interface ExecStatus {
  now?: number;
  rules?: {
    checklist?: string[];
    symbols?: string[];
    min_rr?: number;
    leverage?: number;
    vwap_exchanges?: string[];
    swing?: { checklist?: string[]; symbols?: string[]; min_rr?: number };
    [k: string]: unknown;
  };
  gates?: ExecGates;
  swing_gates?: ExecGates;
  lock?: { until: number; reason?: string } | null;
  accounts?: ExecAccount[];
  positions?: ExecPosition[];
  swing_positions?: ExecPosition[];
  open_orders?: ExecOpenOrder[];
  open_trades?: ExecOpenTrade[];
  errors?: string[];
}

export interface ExecOrderBody {
  strategy: ExecStrategy;
  exchange: string;
  market: "futures" | "spot";
  symbol: string;
  side: ExecSide;
  type: "market" | "limit";
  entry: number | null;
  stop: number;
  tp: number;
  checklist: string[];
  setup?: string | null;
  notes?: string | null;
}

export interface ExecPlan {
  entry?: number;
  price?: number;
  qty?: number;
  notional?: number;
  risk_usd?: number;
  risk_pct?: number;
  leverage?: number | null;
  liq_dist_pct?: number | null;
  margin?: number;
  margin_pct?: number;
  fees_round_trip?: number;
  rr?: number;
  dry_run?: boolean;
  loss_if_stop?: number;
  gain_if_tp?: number;
  capped_by_margin?: boolean;
}

export interface ExecOrderResult {
  ok: boolean;
  errors?: string[];
  plan?: ExecPlan;
  simulated?: boolean;
  id?: string;
  warning?: string;
}

/* ── Requests ───────────────────────────────────────────────────────────── */

export function execStatus(fresh = false, signal?: AbortSignal): Promise<ExecStatus> {
  return journalFetch<ExecStatus>(`/exec/status${fresh ? "?fresh=1" : ""}`, signal);
}

export const execPreview = (b: ExecOrderBody) => journalPost<ExecOrderResult>("/exec/preview", b);
export const execOrder = (b: ExecOrderBody) => journalPost<ExecOrderResult>("/exec/order", b);

export const execStop = (b: { exchange: string; market: string; symbol: string; side: ExecSide; stop: number }) =>
  journalPost<{ ok: boolean; simulated?: boolean }>("/exec/stop", b);

export const execTp = (b: { exchange: string; market: string; symbol: string; side: ExecSide; tp: number | null }) =>
  journalPost<{ ok: boolean; simulated?: boolean }>("/exec/tp", b);

export const execClose = (b: { exchange: string; market: string; symbol: string; side: ExecSide; pct: number }) =>
  journalPost<{ ok: boolean; simulated?: boolean }>("/exec/close", b);

export const execCancel = (b: { id: string } | { exchange: string; order_id: string }) =>
  journalPost<{ ok: boolean }>("/exec/cancel", b);

/** Switches an account between simulation (`dry_run: true`) and live orders. */
export const execAccountMode = (b: { exchange: string; dry_run: boolean }) =>
  journalPost<{ ok?: boolean }>("/exec/accounts/mode", b);

/* ── Mappers ────────────────────────────────────────────────────────────── */

const num = (v: unknown): number => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);

/** The account orders go to: the one asked for if it is still connected, else the first. */
export function pickAccount(accounts: ExecAccount[] | undefined, wanted: string): ExecAccount | null {
  const list = (accounts ?? []).filter((a) => a.exchange === "binance" || a.exchange === "bitget");
  return list.find((a) => a.exchange === wanted) ?? list[0] ?? null;
}

/** A gateway position, in the shape the chart and the positions table draw. */
export function toPosition(p: ExecPosition): Position {
  const long = p.side === "long";
  const size = num(p.size);
  const notional = num(p.notional) || size * num(p.mark);
  const leverage = num(p.leverage) || 1;
  const initialMargin = notional / leverage;
  const upnl = num(p.upnl);
  return {
    symbol: p.symbol,
    positionAmt: long ? size : -size,
    entryPrice: num(p.entry),
    markPrice: num(p.mark),
    unrealizedProfit: upnl,
    percentage: initialMargin > 0 ? (upnl / initialMargin) * 100 : 0,
    leverage,
    side: long ? "LONG" : "SHORT",
    liquidationPrice: num(p.liq),
    notional,
    initialMargin,
    maintMargin: 0,
    marginType: "isolated",
    ...(p.stop ? { stopLoss: num(p.stop) } : {}),
    ...(p.tp ? { takeProfit: num(p.tp) } : {}),
  };
}

/**
 * An open entry order. `side` on the gateway is the position's; the order's
 * own side is a BUY when it opens a long or closes a short.
 */
export function toOrder(o: ExecOpenOrder): Order {
  const buy = o.reduce ? o.side === "short" : o.side === "long";
  const t = o.ts ? o.ts * 1000 : 0;
  return {
    orderId: o.order_id,
    clientOrderId: o.cid ?? "",
    symbol: o.symbol,
    side: buy ? "BUY" : "SELL",
    type: "LIMIT",
    status: "NEW",
    price: num(o.price),
    origQty: num(o.qty),
    executedQty: 0,
    time: t,
    updateTime: t,
    reduceOnly: !!o.reduce,
    isPerp: o.market !== "spot",
    tradeId: o.trade_id ?? null,
  };
}

/** The account's futures wallet as the one balance row the panels read. */
export function toBalance(eq: ExecAccountEquity | null | undefined): AssetBalance[] {
  if (!eq) return [];
  const free = num(eq.futures_available);
  const total = num(eq.futures_equity) || num(eq.total);
  return [{ asset: "USDT", free, locked: Math.max(0, total - free) }];
}

/** Everything the status says about one exchange account, mapped. */
export function accountView(st: ExecStatus, exchange: string) {
  const futures = (p: { exchange: string; market: string }) => p.exchange === exchange && p.market === "futures";
  const positions = [...(st.positions ?? []), ...(st.swing_positions ?? [])].filter(futures).map(toPosition);
  const orders = (st.open_orders ?? []).filter((o) => o.exchange === exchange && !o.reduce).map(toOrder);
  const account = (st.accounts ?? []).find((a) => a.exchange === exchange) ?? null;
  return { positions, orders, balance: toBalance(account?.equity), account };
}

/** The gates that apply to an account's strategy. */
export function gatesFor(st: ExecStatus | null, strategy: ExecStrategy): ExecGates | null {
  if (!st) return null;
  return (strategy === "swing" ? st.swing_gates : st.gates) ?? null;
}

/** The checklist the gateway requires before it takes an order. */
export function checklistFor(st: ExecStatus | null, strategy: ExecStrategy): string[] {
  const r = st?.rules;
  const list = strategy === "swing" ? r?.swing?.checklist : r?.checklist;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

export const toExecSide = (side: "BUY" | "SELL"): ExecSide => (side === "BUY" ? "long" : "short");
export const positionSide = (p: Position): ExecSide => (p.positionAmt > 0 ? "long" : "short");

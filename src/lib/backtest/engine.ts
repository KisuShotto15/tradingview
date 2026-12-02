import type { Candle } from "@/lib/binance/types";

/**
 * Backtest execution model. Pure functions, no state: the store feeds candles in.
 *
 * Rules (written down so a result can be audited):
 * - Entry is a market order at the CLOSE of the last revealed candle, worsened by
 *   slippage. Nothing after that candle is looked at to decide the fill.
 * - From the next candle on, SL and TP are checked against its high/low. If both
 *   are touched inside the same candle the SL is assumed to have hit first
 *   (the pessimistic reading: intrabar order is unknown).
 * - SL is a stop-market: taker fee plus slippage, and a gap past the stop fills at
 *   the candle open. TP is a limit order: maker fee, filled at its price, no slippage.
 * - Fees are a fraction of notional on each side. `net = gross - fees`.
 * - A pending order (entry dragged away from the last close) is a LIMIT when it
 *   sits on the better side of the price (below for a long) and a STOP when it
 *   sits on the worse side. It is checked from the candle after it was placed:
 *   a limit fills at its price (maker, no slippage), a stop fills at its price
 *   or at the open on a gap (taker plus slippage). In the candle that fills it
 *   only the stop-loss is checked — if that candle also reaches the SL the
 *   trade is assumed stopped, and a TP in the same candle is not counted,
 *   because the order of the two inside the candle is unknown.
 */

export type Side = "long" | "short";

export interface CostModel {
  /** Fraction of notional, e.g. 0.0006 = 0.06 %. */
  takerFee: number;
  makerFee: number;
  /** Adverse price move applied to market fills, as a fraction, e.g. 0.0001. */
  slippage: number;
}

export interface OrderInput {
  side: Side;
  /** Close of the last revealed candle, before slippage. */
  price: number;
  time: number;
  sl: number;
  tp: number | null;
  riskUsd: number;
}

export interface Position {
  side: Side;
  plannedEntry: number;
  entry: number;
  entryTime: number;
  size: number;
  sl: number;
  tp: number | null;
  riskUsd: number;
  entryFee: number;
  /** Index of the last candle already examined (the entry candle at open). */
  barsHeld: number;
}

export type ExitReason = "sl" | "tp" | "manual";

export interface ClosedTrade {
  side: Side;
  plannedEntry: number;
  entry: number;
  exit: number;
  entryTime: number;
  exitTime: number;
  size: number;
  sl: number;
  tp: number | null;
  riskUsd: number;
  fees: number;
  gross: number;
  pnl: number;
  r: number;
  reason: ExitReason;
  barsHeld: number;
}

const dir = (s: Side) => (s === "long" ? 1 : -1);

/** Returns an error message when the order cannot be opened, else null. */
export function validateOrder(o: OrderInput): string | null {
  if (!(o.price > 0)) return "No price available";
  if (!(o.riskUsd > 0)) return "Risk must be greater than zero";
  if (!(o.sl > 0)) return "Enter a stop-loss";
  if (o.side === "long" && o.sl >= o.price) return "Stop-loss must be below the entry for a long";
  if (o.side === "short" && o.sl <= o.price) return "Stop-loss must be above the entry for a short";
  if (o.tp != null) {
    if (o.side === "long" && o.tp <= o.price) return "Take-profit must be above the entry for a long";
    if (o.side === "short" && o.tp >= o.price) return "Take-profit must be below the entry for a short";
  }
  return null;
}

function makePosition(o: OrderInput, fill: number, feeRate: number): Position {
  const size = o.riskUsd / Math.abs(fill - o.sl);
  return {
    side: o.side,
    plannedEntry: o.price,
    entry: fill,
    entryTime: o.time,
    size,
    sl: o.sl,
    tp: o.tp,
    riskUsd: o.riskUsd,
    entryFee: size * fill * feeRate,
    barsHeld: 0,
  };
}

/** Market entry at `o.price` (the last close), worsened by slippage. */
export function openPosition(o: OrderInput, c: CostModel): Position {
  return makePosition(o, o.price * (1 + dir(o.side) * c.slippage), c.takerFee);
}

export type EntryType = "market" | "limit" | "stop";

/** What an entry at `entry` is when the last close is `last`. */
export function entryTypeFor(side: Side, entry: number, last: number): EntryType {
  if (Math.abs(entry - last) <= Math.abs(last) * 1e-7) return "market";
  const below = entry < last;
  if (side === "long") return below ? "limit" : "stop";
  return below ? "stop" : "limit";
}

/** An entry order waiting for the price: `price` is the order's price. */
export interface WorkingOrder extends OrderInput {
  type: "limit" | "stop";
}

export type WorkingStep =
  | { kind: "none" }
  | { kind: "filled"; position: Position }
  | { kind: "closed"; trade: ClosedTrade };

/** Examine one candle after a working order was placed. */
export function stepWorking(o: WorkingOrder, bar: Candle, c: CostModel): WorkingStep {
  const long = o.side === "long";
  let fill: number;
  let fee: number;
  if (o.type === "limit") {
    const touched = long ? bar.low <= o.price : bar.high >= o.price;
    if (!touched) return { kind: "none" };
    fill = o.price;
    fee = c.makerFee;
  } else {
    const touched = long ? bar.high >= o.price : bar.low <= o.price;
    if (!touched) return { kind: "none" };
    const base = long ? Math.max(bar.open, o.price) : Math.min(bar.open, o.price);
    fill = base * (1 + dir(o.side) * c.slippage);
    fee = c.takerFee;
  }
  const position = makePosition({ ...o, time: bar.time }, fill, fee);
  const hitSl = long ? bar.low <= o.sl : bar.high >= o.sl;
  if (hitSl) {
    const exit = o.sl * (1 - dir(o.side) * c.slippage);
    return { kind: "closed", trade: close(position, exit, bar.time, c.takerFee, "sl") };
  }
  return { kind: "filled", position };
}

function close(p: Position, exit: number, time: number, exitFeeRate: number, reason: ExitReason): ClosedTrade {
  const gross = (exit - p.entry) * p.size * dir(p.side);
  const fees = p.entryFee + p.size * exit * exitFeeRate;
  const pnl = gross - fees;
  return {
    side: p.side,
    plannedEntry: p.plannedEntry,
    entry: p.entry,
    exit,
    entryTime: p.entryTime,
    exitTime: time,
    size: p.size,
    sl: p.sl,
    tp: p.tp,
    riskUsd: p.riskUsd,
    fees,
    gross,
    pnl,
    r: pnl / p.riskUsd,
    reason,
    barsHeld: p.barsHeld,
  };
}

/** Examine one candle that came after the entry. Returns the trade if it closed. */
export function stepCandle(p: Position, bar: Candle, c: CostModel): ClosedTrade | null {
  p.barsHeld += 1;
  const long = p.side === "long";
  const hitSl = long ? bar.low <= p.sl : bar.high >= p.sl;
  if (hitSl) {
    // A gap through the stop fills at the open, not at the stop.
    const base = long ? Math.min(bar.open, p.sl) : Math.max(bar.open, p.sl);
    return close(p, base * (1 - dir(p.side) * c.slippage), bar.time, c.takerFee, "sl");
  }
  const hitTp = p.tp != null && (long ? bar.high >= p.tp : bar.low <= p.tp);
  if (hitTp) return close(p, p.tp as number, bar.time, c.makerFee, "tp");
  return null;
}

/** Walk candles `from..to` inclusive (indexes into `candles`). */
export function advance(p: Position, candles: Candle[], from: number, to: number, c: CostModel): ClosedTrade | null {
  for (let i = Math.max(0, from); i <= Math.min(to, candles.length - 1); i++) {
    const t = stepCandle(p, candles[i], c);
    if (t) return t;
  }
  return null;
}

/** Close by hand at the last revealed close (market: taker fee and slippage). */
export function closeManual(p: Position, price: number, time: number, c: CostModel): ClosedTrade {
  return close(p, price * (1 - dir(p.side) * c.slippage), time, c.takerFee, "manual");
}

/** Unrealised result in R if closed at `price` right now, costs included. */
export function openR(p: Position, price: number, c: CostModel): number {
  return closeManual({ ...p }, price, 0, c).r;
}

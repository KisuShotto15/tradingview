import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { advance, closeManual, entryTypeFor, openPosition, stepCandle, stepWorking, validateOrder, type CostModel } from "./engine";

const free: CostModel = { takerFee: 0, makerFee: 0, slippage: 0 };
const bar = (time: number, open: number, high: number, low: number, close: number): Candle =>
  ({ time, open, high, low, close, volume: 1 });

test("size comes from the risk and the stop distance", () => {
  const p = openPosition({ side: "long", price: 100, time: 1, sl: 99, tp: 103, riskUsd: 10 }, free);
  expect(p.size).toBe(10);
});

test("long hits the take profit: +3R without costs", () => {
  const p = openPosition({ side: "long", price: 100, time: 1, sl: 99, tp: 103, riskUsd: 10 }, free);
  const t = stepCandle(p, bar(2, 100, 103.5, 99.5, 103), free)!;
  expect(t.reason).toBe("tp");
  expect(t.pnl).toBeCloseTo(30, 9);
  expect(t.r).toBeCloseTo(3, 9);
});

test("SL and TP in the same candle: the stop is assumed first", () => {
  const p = openPosition({ side: "long", price: 100, time: 1, sl: 99, tp: 103, riskUsd: 10 }, free);
  const t = stepCandle(p, bar(2, 100, 104, 98, 101), free)!;
  expect(t.reason).toBe("sl");
  expect(t.r).toBeCloseTo(-1, 9);
});

test("a gap through the stop fills at the open", () => {
  const p = openPosition({ side: "short", price: 100, time: 1, sl: 101, tp: null, riskUsd: 10 }, free);
  const t = stepCandle(p, bar(2, 103, 104, 102, 103), free)!;
  expect(t.exit).toBe(103);
  expect(t.r).toBeCloseTo(-3, 9);
});

test("fees and slippage lower the result and are recorded", () => {
  const c: CostModel = { takerFee: 0.001, makerFee: 0.0002, slippage: 0.001 };
  const p = openPosition({ side: "long", price: 100, time: 1, sl: 99, tp: 102, riskUsd: 10 }, c);
  expect(p.entry).toBeCloseTo(100.1, 9);
  const t = stepCandle(p, bar(2, 100, 102.5, 100, 102), c)!;
  const size = 10 / (100.1 - 99);
  expect(t.fees).toBeCloseTo(size * 100.1 * 0.001 + size * 102 * 0.0002, 9);
  expect(t.gross).toBeCloseTo((102 - 100.1) * size, 9);
  expect(t.pnl).toBeCloseTo(t.gross - t.fees, 9);
  expect(t.r).toBeCloseTo(t.pnl / 10, 9);
});

test("advance walks the candles until it closes and ignores the rest", () => {
  const p = openPosition({ side: "short", price: 100, time: 1, sl: 102, tp: 98, riskUsd: 10 }, free);
  const bars = [bar(2, 100, 101, 99.5, 100), bar(3, 100, 100.5, 97.9, 98), bar(4, 98, 105, 97, 104)];
  const t = advance(p, bars, 0, 2, free)!;
  expect(t.reason).toBe("tp");
  expect(t.exitTime).toBe(3);
  expect(t.barsHeld).toBe(2);
});

test("manual close pays taker fee and slippage against you", () => {
  const c: CostModel = { takerFee: 0.001, makerFee: 0, slippage: 0.001 };
  const p = openPosition({ side: "short", price: 100, time: 1, sl: 101, tp: null, riskUsd: 10 }, c);
  const t = closeManual(p, 99, 5, c);
  expect(t.exit).toBeCloseTo(99.099, 9);
  expect(t.reason).toBe("manual");
});

test("validation rejects stops and targets on the wrong side", () => {
  const base = { price: 100, time: 1, riskUsd: 10 };
  expect(validateOrder({ ...base, side: "long", sl: 101, tp: null })).toContain("below");
  expect(validateOrder({ ...base, side: "short", sl: 99, tp: null })).toContain("above");
  expect(validateOrder({ ...base, side: "long", sl: 99, tp: 98 })).toContain("above");
  expect(validateOrder({ ...base, side: "long", sl: 99, tp: 101 })).toBe(null);
});

test("an entry away from the close is a limit on the better side and a stop on the worse", () => {
  expect(entryTypeFor("long", 100, 100)).toBe("market");
  expect(entryTypeFor("long", 99, 100)).toBe("limit");
  expect(entryTypeFor("long", 101, 100)).toBe("stop");
  expect(entryTypeFor("short", 101, 100)).toBe("limit");
  expect(entryTypeFor("short", 99, 100)).toBe("stop");
});

test("a stop entry gapped through fills at the open with slippage and taker fee", () => {
  const c: CostModel = { takerFee: 0.001, makerFee: 0, slippage: 0.001 };
  const w = { side: "long" as const, type: "stop" as const, price: 101, time: 1, sl: 99, tp: 110, riskUsd: 10 };
  expect(stepWorking(w, bar(2, 100, 100.9, 99.5, 100.5), c).kind).toBe("none");
  const s = stepWorking(w, bar(3, 102, 103, 101.5, 102.5), c);
  if (s.kind !== "filled") throw new Error("expected a fill");
  expect(s.position.entry).toBeCloseTo(102 * 1.001, 9);
  expect(s.position.entryTime).toBe(3);
  expect(s.position.size).toBeCloseTo(10 / (102.102 - 99), 9);
});

test("a fill candle that also reaches the stop is a loss; its target is not counted", () => {
  const w = { side: "short" as const, type: "limit" as const, price: 101, time: 1, sl: 102, tp: 98, riskUsd: 10 };
  const s = stepWorking(w, bar(2, 100, 102.5, 97, 99), free);
  if (s.kind !== "closed") throw new Error("expected a stop");
  expect(s.trade.reason).toBe("sl");
  expect(s.trade.r).toBeCloseTo(-1, 9);
});

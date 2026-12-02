import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { entryContext } from "./context";

// 2024-01-02 15:00 UTC = 10:00 New York, so every bar below is in one NY session.
const T0 = Date.UTC(2024, 0, 2, 15, 0) / 1000;
const bar = (i: number, h: number, l: number, c: number, v = 1): Candle =>
  ({ time: T0 + i * 300, open: c, high: h, low: l, close: c, volume: v });

test("sigma and band width follow the volume-weighted mean and deviation", () => {
  // typical prices 99 and 101, equal volume: vwap 100, sd 1
  const candles = [bar(0, 99, 99, 99), bar(1, 101, 101, 101)];
  const c = entryContext(candles, 1)!;
  expect(c.vwap).toBeCloseTo(100, 9);
  expect(c.sd).toBeCloseTo(1, 9);
  expect(c.sigma).toBeCloseTo(1, 9);
  expect(c.band_width_pct).toBeCloseTo(6, 9);
  expect(c.rsi6).toBe(null); // not enough bars yet
});

test("uses nothing after the entry candle", () => {
  const base = Array.from({ length: 40 }, (_, i) => bar(i, 100 + (i % 5), 99 + (i % 5), 99.5 + (i % 5)));
  const withFuture = [...base, bar(40, 500, 400, 450, 1000)];
  expect(entryContext(withFuture, 39)).toEqual(entryContext(base, 39));
});

test("RSI(6) is 100 on a straight rise and the stochastic is reported once warmed up", () => {
  const rise = Array.from({ length: 60 }, (_, i) => bar(i, 100 + i + 1, 100 + i - 1, 100 + i));
  const c = entryContext(rise, 59)!;
  expect(c.rsi6).toBeCloseTo(100, 6);
  expect(c.stoch_k).not.toBe(null);
  expect(entryContext(rise, 99)).toBe(null);
});

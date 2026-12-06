import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { vumanchu } from "./vumanchu";
import { emaSeries, smaSeries } from "./helpers";
import type { Candle } from "@/lib/binance/types";

const candles: Candle[] = Array.from({ length: 300 }, (_, i) => {
  const c = 100 + 10 * Math.sin(i / 9) + i * 0.05;
  const o = c - Math.cos(i / 5);
  return { time: 1_700_000_000 + i * 300, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 10 } as Candle;
});

test("emaSeries skips a leading warm-up instead of poisoning every value", () => {
  const out = emaSeries([NaN, NaN, 1, 2, 3, 4], 2);
  expect(Number.isNaN(out[2])).toBe(true);
  expect(out[3]).toBe(1.5);
  expect(out[5]).toBeCloseTo(3.5, 6);
});

test("vumanchu produces finite WaveTrend values for every bar past warm-up", () => {
  const pts = vumanchu(candles);
  expect(pts.length > 250).toBe(true);
  for (const p of pts) {
    expect(Number.isFinite(p.wt1) && Number.isFinite(p.wt2) && Number.isFinite(p.vwap)).toBe(true);
  }
  const range = Math.max(...pts.map((p) => p.wt2)) - Math.min(...pts.map((p) => p.wt2));
  expect(range > 20).toBe(true);
});

test("smaSeries skips a leading warm-up too", () => {
  const out = smaSeries([NaN, 2, 4, 6], 2);
  expect(Number.isNaN(out[1])).toBe(true);
  expect(out[2]).toBe(3);
  expect(out[3]).toBe(5);
});

test("vumanchu carries the original's Stochastic RSI, bounded 0..100", () => {
  const pts = vumanchu(candles);
  const ks = pts.map((p) => p.stochK).filter((v) => Number.isFinite(v));
  const ds = pts.map((p) => p.stochD).filter((v) => Number.isFinite(v));
  expect(ks.length > 200 && ds.length > 200).toBe(true);
  expect(Math.min(...ks) > -1e-9 && Math.max(...ks) < 100 + 1e-9).toBe(true);
  expect(Math.max(...ks) - Math.min(...ks) > 50).toBe(true);
});

test("the MFI area scales with its multiplier and shifts by its Y pos", () => {
  // TradingView setups often raise "MFI Area multiplier" (600 against the
  // original 150); the area is (sma * mult) - posY, so 4x the multiplier is
  // 4x the area once the offset is taken back out.
  const a = vumanchu(candles, { mfiMult: 150, mfiPosY: 0 });
  const b = vumanchu(candles, { mfiMult: 600, mfiPosY: 0 });
  const c = vumanchu(candles, { mfiMult: 600, mfiPosY: 2.5 });
  const i = a.length - 1;
  expect(b[i].mfi).toBeCloseTo(a[i].mfi * 4, 6);
  expect(c[i].mfi).toBeCloseTo(b[i].mfi - 2.5, 6);
});

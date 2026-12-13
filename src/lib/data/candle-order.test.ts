import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { orderCandles } from "./candle-order";

const c = (time: number, close = time, extra: Partial<Candle> = {}): Candle =>
  ({ time, open: close, high: close, low: close, close, volume: 1, ...extra });

test("clean input comes back untouched", () => {
  const a = [c(1), c(2), c(3)];
  expect(orderCandles(a)).toBe(a);
});

test("sorts, keeps the later of two bars at one time, drops broken bars", () => {
  const out = orderCandles([c(2), c(1), c(3, 30), c(3, 31), c(4, NaN)]);
  expect(out.map((x) => x.time)).toEqual([1, 2, 3]);
  expect(out[2].close).toBe(31);
});

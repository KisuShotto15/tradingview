import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { rangeForSetVisibleRange, toLibLog, wheelFactor, zoomPriceRange } from "./price-zoom";

test("a notch up zooms in around the focus, a notch down zooms out", () => {
  const r = { from: 100, to: 200 };
  const zin = zoomPriceRange(r, 150, wheelFactor(-100, 0), 100, false)!;
  expect(zin.to - zin.from < 100).toBe(true);
  expect(Math.abs((zin.from + zin.to) / 2 - 150) < 1e-9).toBe(true);
  const zout = zoomPriceRange(r, 150, wheelFactor(100, 0), 100, false)!;
  expect(zout.to - zout.from > 100).toBe(true);
});

test("a spinning wheel is bounded by the data's span", () => {
  let r = { from: 59000, to: 61000 };
  for (let i = 0; i < 200; i++) r = zoomPriceRange(r, 60000, wheelFactor(-100, 0), 2000, false)!;
  expect(Math.round(r.to - r.from)).toBe(60);
  for (let i = 0; i < 400; i++) r = zoomPriceRange(r, 60000, wheelFactor(100, 0), 2000, false)!;
  expect(Math.round(r.to - r.from)).toBe(60000);
});

test("log scales zoom in log space and stay around the price", () => {
  const r = zoomPriceRange({ from: 59000, to: 61000 }, 60000, wheelFactor(-100, 0), 2000, true)!;
  expect(r.from > 59000 && r.to < 61000).toBe(true);
  let z = { from: 59000, to: 61000 };
  for (let i = 0; i < 300; i++) z = zoomPriceRange(z, 60000, wheelFactor(100, 0), 2000, true)!;
  expect(z.from > 0 && Number.isFinite(z.to)).toBe(true);
});

test("on a log scale the range handed back is the library's internal log value, not a price", () => {
  const range = { from: 59000, to: 61000 };
  const set = rangeForSetVisibleRange(range, true, range);
  expect(Math.abs(set.from - (Math.log10(59000.0001) + 4)) < 1e-9).toBe(true);
  expect(set.to < 10).toBe(true);
  expect(rangeForSetVisibleRange(range, false, range)).toEqual(range);
  expect(toLibLog(0, { logicalOffset: 4, coordOffset: 0.0001 })).toBe(0);
});

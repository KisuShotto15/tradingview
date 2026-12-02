import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { barsForDays, loadHistory, MAX_HISTORY_BARS, replayWindowStart } from "./history";

const mk = (t: number): Candle => ({ time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 });
// A fake exchange with bars at t = 1..5000 (step 1); returns the `limit` bars before `before`.
const exchange = (before: number, limit = 1000) => {
  const hi = Math.min(before - 1, 5000);
  const lo = Math.max(1, hi - limit + 1);
  return Promise.resolve(Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => mk(lo + i)));
};

test("pages back until the target is reached, ascending and unique", async () => {
  const got = await loadHistory({ fetchOlder: exchange, oldest: 3001, targetBars: 2500 });
  expect(got.length).toBe(3000);
  expect(got[0].time).toBe(1);
  expect(got[got.length - 1].time).toBe(3000);
  for (let i = 1; i < got.length; i++) expect(got[i].time).toBeGreaterThan(got[i - 1].time);
});

test("stops when the exchange has nothing older", async () => {
  const got = await loadHistory({ fetchOlder: exchange, oldest: 501, targetBars: 9000 });
  expect(got.length).toBe(500);
});

test("cancelling stops the paging and reports progress", async () => {
  let n = 0;
  const seen: number[] = [];
  const got = await loadHistory({
    fetchOlder: exchange, oldest: 5001, targetBars: 4000,
    isCancelled: () => n >= 1, onProgress: (c) => { n++; seen.push(c); },
  });
  expect(got.length).toBe(1000);
  expect(seen).toEqual([1000]);
});

test("the draw window moves in whole chunks and keeps context behind the playhead", () => {
  expect(replayWindowStart(0)).toBe(0);
  expect(replayWindowStart(2999)).toBe(0);
  expect(replayWindowStart(4000)).toBe(1000);
  expect(replayWindowStart(4999)).toBe(1000);
  for (const c of [3500, 12345, 25999]) {
    const w = c - replayWindowStart(c) + 1;
    expect(w).toBeGreaterThan(3000 - 1);
    expect(w).toBeLessThan(4001);
  }
});

test("days to bars is capped", () => {
  expect(barsForDays(30, 300)).toBe(8640);
  expect(barsForDays(90, 60)).toBe(MAX_HISTORY_BARS);
  expect(barsForDays(0, 300)).toBe(0);
});

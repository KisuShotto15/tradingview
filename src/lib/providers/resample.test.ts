import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { resampleEpoch, resampleSession, type Bar } from "./resample";

const bar = (time: number, close: number): Bar =>
  ({ time, open: close, high: close + 1, low: close - 1, close, volume: 10, isFinal: true });
const H = 3600;

test("4h bars from 1h are anchored to each session's open", () => {
  // Two 7-bar sessions (09:30..15:30), a 17.5h gap between them.
  const day1 = Array.from({ length: 7 }, (_, i) => bar(34200 + i * H, 100 + i));
  const day2 = Array.from({ length: 7 }, (_, i) => bar(86400 + 34200 + i * H, 200 + i));
  const out = resampleSession([...day1, ...day2], H, 4 * H);
  expect(out.map((b) => b.time)).toEqual([34200, 34200 + 4 * H, 86400 + 34200, 86400 + 34200 + 4 * H]);
  expect(out[0].open).toBe(100);
  expect(out[0].close).toBe(103);
  expect(out[0].high).toBe(104);
  expect(out[0].low).toBe(99);
  expect(out[0].volume).toBe(40);
  expect(out[1].close).toBe(106);
});

test("3d bars are anchored to the epoch", () => {
  const D = 86400;
  const out = resampleEpoch([bar(0, 1), bar(D, 2), bar(2 * D, 3), bar(3 * D, 4)], 3 * D);
  expect(out.map((b) => [b.time, b.close])).toEqual([[0, 3], [3 * D, 4]]);
});

test("a finer target than the source is left alone", () => {
  const a = [bar(0, 1)];
  expect(resampleSession(a, H, H)).toBe(a);
});

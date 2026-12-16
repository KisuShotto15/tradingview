import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { newSmoothRangeState, stepSmoothRange } from "./smooth-autoscale";

const opts = { duration: 200, log: () => false };

test("a new range is eased in, not jumped to, and lands exactly", () => {
  const s = newSmoothRangeState();
  expect(stepSmoothRange(s, { minValue: 100, maxValue: 200 }, 0, opts).range).toEqual({ minValue: 100, maxValue: 200 });
  const mid = stepSmoothRange(s, { minValue: 150, maxValue: 180 }, 1000, opts);
  expect(mid.animating).toBe(true);
  expect(mid.range).toEqual({ minValue: 100, maxValue: 200 });
  const half = stepSmoothRange(s, { minValue: 150, maxValue: 180 }, 1100, opts);
  expect(half.animating).toBe(true);
  expect(half.range!.minValue > 100 && half.range!.minValue < 150).toBe(true);
  expect(half.range!.maxValue < 200 && half.range!.maxValue > 180).toBe(true);
  const end = stepSmoothRange(s, { minValue: 150, maxValue: 180 }, 1200, opts);
  expect(end).toEqual({ range: { minValue: 150, maxValue: 180 }, animating: false });
});

test("a target that moves mid-way is chased from where the scale is", () => {
  const s = newSmoothRangeState();
  stepSmoothRange(s, { minValue: 100, maxValue: 200 }, 0, opts);
  stepSmoothRange(s, { minValue: 150, maxValue: 180 }, 1000, opts);
  const at = stepSmoothRange(s, { minValue: 150, maxValue: 180 }, 1100, opts).range!;
  const next = stepSmoothRange(s, { minValue: 140, maxValue: 190 }, 1100, opts);
  expect(next.range).toEqual(at);
  expect(next.animating).toBe(true);
});

test("another market, a snap or no motion is fitted at once", () => {
  const s = newSmoothRangeState();
  stepSmoothRange(s, { minValue: 59000, maxValue: 61000 }, 0, opts);
  expect(stepSmoothRange(s, { minValue: 50, maxValue: 70 }, 10, opts).animating).toBe(false);
  expect(stepSmoothRange(s, { minValue: 55, maxValue: 65 }, 20, { ...opts, snap: true }).range).toEqual({ minValue: 55, maxValue: 65 });
  expect(stepSmoothRange(s, { minValue: 40, maxValue: 60 }, 30, { ...opts, duration: 0 }).animating).toBe(false);
  expect(stepSmoothRange(s, null, 40, opts).range).toBe(null);
  expect(stepSmoothRange(s, { minValue: 1, maxValue: 70 }, 50, opts).animating).toBe(false);
});

test("on a log scale the midpoint is geometric", () => {
  const s = newSmoothRangeState();
  const log = { duration: 200, log: () => true };
  stepSmoothRange(s, { minValue: 10, maxValue: 1000 }, 0, log);
  stepSmoothRange(s, { minValue: 10, maxValue: 10000 }, 1000, log);
  const r = stepSmoothRange(s, { minValue: 10, maxValue: 10000 }, 1100, log).range!;
  // easeOutCubic(0.5) = 0.875 of the way in log space: 10^(3 + 0.875).
  expect(Math.abs(r.maxValue - 10 ** 3.875) < 1e-6).toBe(true);
});

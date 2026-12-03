import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { IChartApi } from "lightweight-charts";
import { logicalToX, timeToX } from "./coords";

// Mimics lightweight-charts: whole indexes map to bar centres, anything
// fractional comes back as 0, and a time that is not a bar has no coordinate.
const SPACING = 10;
const fakeChart = (times: number[]) =>
  ({
    timeScale: () => ({
      logicalToCoordinate: (i: number) => (Number.isInteger(i) ? 100 + i * SPACING : 0),
      timeToCoordinate: (t: number) => {
        const i = times.indexOf(t);
        return i < 0 ? null : 100 + i * SPACING;
      },
    }),
  }) as unknown as IChartApi;

test("a fractional logical index lands between its bars, not at the left edge", () => {
  const chart = fakeChart([]);
  expect(logicalToX(chart, 4)).toBe(140);
  expect(logicalToX(chart, 4.25)).toBe(142.5);
  expect(logicalToX(chart, -1.5)).toBe(85);
});

test("a 5m anchor on a 1h chart sits inside its hour, past the last bar too", () => {
  const hours = [0, 3600, 7200, 10800];
  const candles = hours.map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
  const chart = fakeChart(hours);
  expect(timeToX(chart, 3600 + 15 * 60, candles, 3600)).toBe(112.5);
  expect(timeToX(chart, 10800 + 30 * 60, candles, 3600)).toBe(135);
});

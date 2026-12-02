import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { visibleHighLow } from "./high-low";

const bars = [
  { high: 10, low: 5 },
  { high: 14, low: 8 },
  { high: 12, low: 3 },
  { high: 20, low: 11 },
];

describe("visibleHighLow", () => {
  it("only reads the bars in view", () => {
    expect(visibleHighLow(bars, 0, 2)).toEqual({ high: 14, low: 3 });
    expect(visibleHighLow(bars, 1, 1)).toEqual({ high: 14, low: 8 });
  });

  it("drops a bar only partly in view at a fractional edge", () => {
    expect(visibleHighLow(bars, 0.4, 2.6)).toEqual({ high: 14, low: 3 });
  });

  it("clamps a range that runs past the data", () => {
    expect(visibleHighLow(bars, -50, 200)).toEqual({ high: 20, low: 3 });
  });

  it("returns null with nothing in view", () => {
    expect(visibleHighLow(bars, 10, 20)).toBe(null);
    expect(visibleHighLow([], 0, 5)).toBe(null);
    expect(visibleHighLow(bars, 1.2, 1.8)).toBe(null);
  });
});

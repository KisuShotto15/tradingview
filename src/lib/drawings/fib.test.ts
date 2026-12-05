import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { fibExtensionLevels, FIB_EXT_RATIOS_DEFAULT, fibLabel, fibLevelColor, fibPrice, parseFibLevel } from "./fib";

describe("fibExtensionLevels", () => {
  it("projects levels from C by the A→B move (up move)", () => {
    // A=100, B=200 (move +100), C=150.
    const out = fibExtensionLevels(100, 200, 150, [0, 1, 1.618]);
    expect(out.map((l) => l.price)).toEqual([150, 250, 311.8]);
  });

  it("handles a down move (negative range)", () => {
    // A=200, B=100 (move -100), C=150.
    const out = fibExtensionLevels(200, 100, 150, [0, 0.618, 1]);
    expect(out.map((l) => Math.round(l.price * 10) / 10)).toEqual([150, 88.2, 50]);
  });

  it("preserves ratios alongside prices", () => {
    const out = fibExtensionLevels(0, 10, 0, FIB_EXT_RATIOS_DEFAULT);
    expect(out.map((l) => l.ratio)).toEqual(FIB_EXT_RATIOS_DEFAULT);
    // move = 10, C = 0 → price == ratio*10
    expect(out.map((l) => l.price)).toEqual(FIB_EXT_RATIOS_DEFAULT.map((r) => r * 10));
  });
});

describe("fib retracement levels", () => {
  it("labels a level as a percentage with its price by default", () => {
    expect(fibLabel(0.75, "3.10")).toBe("75.0%  3.10");
  });
  it("labels the bare ratio with no price when asked", () => {
    expect(fibLabel(0.75, "3.10", { asPercent: false, showPrice: false })).toBe("0.75");
    expect(fibLabel(0, "3.10", { asPercent: false, showPrice: false })).toBe("0");
  });
  it("takes a level's own colour over the ladder's", () => {
    expect(fibLevelColor(0.75, { "0.75": "#ff1744" })).toBe("#ff1744");
    expect(fibLevelColor(0.5)).toBe("#26a69a");
    expect(fibLevelColor(0.75)).toBe("#787b86");
  });
  it("parses typed levels, commas included", () => {
    expect(parseFibLevel("0,75")).toBe(0.75);
    expect(parseFibLevel(" 1.272 ")).toBe(1.272);
    expect(parseFibLevel("")).toBe(null);
    expect(parseFibLevel("abc")).toBe(null);
  });
  it("puts 1 at a and 0 at b, as TradingView does", () => {
    expect(fibPrice(100, 200, 1)).toBe(100);
    expect(fibPrice(100, 200, 0)).toBe(200);
    expect(fibPrice(100, 200, 0.75)).toBe(125);
  });
  it("spaces the levels in log price on a log chart", () => {
    expect(Math.round(fibPrice(100, 10000, 0.5, true))).toBe(1000);
    expect(Math.round(fibPrice(100, 10000, 1, true))).toBe(100);
    expect(Math.round(fibPrice(100, 10000, 0, true))).toBe(10000);
    // Non-positive prices cannot be logged: linear instead.
    expect(fibPrice(-100, 100, 0.5, true)).toBe(0);
  });
});

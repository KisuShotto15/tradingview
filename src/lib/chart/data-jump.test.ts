import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { isDataJump } from "./data-jump";
import type { Candle } from "@/lib/binance/types";

const bars = (from: number, n: number): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ time: from + i * 300, open: 1, high: 1, low: 1, close: 1, volume: 1 }) as Candle);

describe("isDataJump", () => {
  it("is not a jump to step a bar or refetch the same bars", () => {
    expect(isDataJump(bars(0, 100), bars(0, 101), 300)).toBe(false);
    expect(isDataJump(bars(0, 100), bars(0, 99), 300)).toBe(false);
    expect(isDataJump(bars(0, 100), bars(0, 100), 300)).toBe(false);
  });
  it("is a jump to go to another day, either way, even when the arrays overlap", () => {
    expect(isDataJump(bars(0, 1000), bars(288 * 300, 1000), 300)).toBe(true);
    expect(isDataJump(bars(288 * 300, 1000), bars(0, 1000), 300)).toBe(true);
  });
  it("is a jump to start from nothing", () => {
    expect(isDataJump([], bars(0, 10), 300)).toBe(true);
  });
});

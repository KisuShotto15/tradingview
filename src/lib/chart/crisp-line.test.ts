import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { crispHLine } from "./crisp-line";

describe("crispHLine", () => {
  it("covers exactly one pixel row at ratio 1, like a 1px price line", () => {
    // lightweight-charts: row = round(202.6) = 203, stroked at 203.5 → row 203.
    expect(crispHLine(202.6, 1, 1)).toEqual({ y: 203.5, strokeWidth: 1 });
    expect(crispHLine(202.4, 1, 1)).toEqual({ y: 202.5, strokeWidth: 1 });
  });

  it("uses floor(width × ratio) device pixels, centred like the chart", () => {
    // ratio 2: 2 device px, centred on the rounded device row (even width).
    expect(crispHLine(100.3, 1, 2)).toEqual({ y: 100.5, strokeWidth: 1 });
    // ratio 3: 3 device px, odd → half-pixel centre.
    const r3 = crispHLine(100.3, 1, 3);
    expect(r3.strokeWidth).toBe(1);
    expect(Math.abs(r3.y - 301.5 / 3) < 1e-9).toBe(true);
  });

  it("never goes below one device pixel", () => {
    expect(crispHLine(10, 1, 0.5).strokeWidth).toBe(2);
  });
});

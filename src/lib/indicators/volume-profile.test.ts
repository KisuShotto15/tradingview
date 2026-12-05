import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { visibleSlice, volumeProfile } from "./volume-profile";

const bar = (open: number, high: number, low: number, close: number, volume: number) => ({
  open, high, low, close, volume,
});

describe("volumeProfile", () => {
  it("spreads a bar's volume over the rows it covers, by overlap", () => {
    // One up bar 0..10 over 10 rows: one unit per row.
    const p = volumeProfile([bar(0, 10, 0, 10, 10)], 10)!;
    expect(p.rows.length).toBe(10);
    for (const r of p.rows) {
      expect(Math.abs(r.up - 1) < 1e-9).toBe(true);
      expect(r.down).toBe(0);
    }
  });

  it("splits up and down volume by the bar's direction", () => {
    const p = volumeProfile([bar(0, 10, 0, 10, 10), bar(10, 10, 0, 0, 30)], 2)!;
    expect(p.rows[0].up).toBe(5);
    expect(p.rows[0].down).toBe(15);
  });

  it("finds the POC and keeps the total volume", () => {
    const candles = [bar(0, 10, 0, 5, 10), bar(4, 5, 4, 5, 100), bar(8, 10, 8, 9, 5)];
    const p = volumeProfile(candles, 10)!;
    const sum = p.rows.reduce((s, r) => s + r.up + r.down, 0);
    expect(Math.abs(sum - 115) < 1e-9).toBe(true);
    expect(p.poc).toBe(4);
    expect(p.pocPrice).toBe(4.5);
    expect(p.maxTotal).toBe(p.rows[4].up + p.rows[4].down);
  });

  it("puts a flat bar's whole volume in its row", () => {
    const p = volumeProfile([bar(0, 10, 0, 10, 10), bar(7.5, 7.5, 7.5, 7.5, 50)], 4)!;
    expect(p.rows[3].up).toBe(2.5 + 50);
  });

  it("grows the value area toward the heavier side until it holds the share", () => {
    // Rows 0..4 hold 10, 30, 40, 15, 5: POC row 2, then 30 below beats 15 above.
    const vols = [10, 30, 40, 15, 5];
    const candles = vols.map((v, i) => bar(i + 0.5, i + 0.5, i + 0.5, i + 0.5, v));
    const p = volumeProfile(candles, 5, 70)!;
    expect(p.poc).toBe(2);
    expect(p.vaLow).toBe(1);
    expect(p.vaHigh).toBe(2);
    const p2 = volumeProfile(candles, 5, 80)!;
    expect([p2.vaLow, p2.vaHigh]).toEqual([1, 3]);
  });

  it("returns null with no volume or no bars", () => {
    expect(volumeProfile([], 10)).toBeNull();
    expect(volumeProfile([bar(1, 2, 0, 1, 0)], 10)).toBeNull();
  });

  it("survives a flat range", () => {
    const p = volumeProfile([bar(5, 5, 5, 5, 3), bar(5, 5, 5, 5, 4)], 24)!;
    expect(p.rows[p.poc].up).toBe(7);
  });
});

describe("visibleSlice", () => {
  it("clamps a logical range to the array", () => {
    const a = [0, 1, 2, 3, 4];
    expect(visibleSlice(a, -3.2, 1.6)).toEqual([0, 1]);
    expect(visibleSlice(a, 2.1, 99)).toEqual([3, 4]);
    expect(visibleSlice(a, 7, 9)).toEqual([]);
  });
});

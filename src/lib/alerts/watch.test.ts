import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { barCrosses, closedBars, evaluateAlert, evaluateDrawing, justClosed, parseKlines, venueFor } from "./watch";
import type { PriceAlert } from "@/lib/store/alerts-store";
import type { Candle } from "@/lib/binance/types";
import type { Drawing } from "@/lib/drawings/types";

const bar = (time: number, o: number, h: number, l: number, c: number): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 1 });
const T = 1_700_000_040; // a minute boundary
const alert = (extra: Partial<PriceAlert> = {}): PriceAlert => ({
  id: "a", symbol: "BTCUSDT", condition: "crossing", value: 100, trigger: "once", expiresAt: null,
  message: "", sound: false, toast: true, enabled: true, createdAt: 0, ...extra,
});

describe("venueFor", () => {
  it("reads the prefix and the perp suffix", () => {
    expect(venueFor("BTCUSDT")).toEqual({ exchange: "binance-spot", raw: "BTCUSDT" });
    expect(venueFor("BTCUSDT.P")).toEqual({ exchange: "binance-perp", raw: "BTCUSDT" });
    expect(venueFor("BYBIT:SOLUSDT.P")).toEqual({ exchange: "bybit", raw: "SOLUSDT" });
    expect(venueFor("BITGET:SOLUSDT.P")).toEqual({ exchange: "bitget", raw: "SOLUSDT" });
    expect(venueFor("BTCUSDT/ETHUSDT")).toBe(null);
  });
});

describe("parseKlines", () => {
  it("puts Bybit's newest-first list in time order", () => {
    const out = parseKlines({ exchange: "bybit", raw: "X" }, { result: { list: [["120000", "2", "3", "1", "2", "5"], ["60000", "1", "2", "0.5", "1.5", "4"]] } });
    expect(out.map((c) => c.time)).toEqual([60, 120]);
  });
  it("reads Bitget's oldest-first data array", () => {
    const out = parseKlines({ exchange: "bitget", raw: "X" }, { code: "00000", data: [["60000", "1", "2", "0.5", "1.5", "4", "6"], ["120000", "2", "3", "1", "2", "5", "10"]] });
    expect(out.map((c) => c.time)).toEqual([60, 120]);
    expect(out[1].close).toBe(2);
  });
});

describe("bar selection", () => {
  it("drops the live bar and recognises the one that just closed", () => {
    const bars = [bar(T - 120, 1, 1, 1, 1), bar(T - 60, 1, 1, 1, 1), bar(T, 1, 1, 1, 1)];
    const closed = closedBars(bars, "1m", (T + 5) * 1000);
    expect(closed.length).toBe(2);
    expect(justClosed(closed[1], "1m", (T + 5) * 1000)).toBe(true);
    expect(justClosed(closed[1], "1m", (T + 200) * 1000)).toBe(false);
  });
});

describe("barCrosses", () => {
  it("counts a wick through the level", () => {
    expect(barCrosses(100, 98, bar(0, 98, 101, 97, 98), "cross-up")).toBe(true);
    expect(barCrosses(100, 98, bar(0, 98, 99, 97, 98), "cross")).toBe(false);
    expect(barCrosses(100, 102, bar(0, 102, 103, 99, 102), "cross-down")).toBe(true);
    expect(barCrosses(100, 102, bar(0, 102, 103, 99, 102), "cross-up")).toBe(false);
  });
});

describe("evaluateAlert", () => {
  const now = (T + 5) * 1000;
  const bars = [bar(T - 120, 95, 96, 94, 95), bar(T - 60, 95, 101, 94, 96), bar(T, 96, 96, 96, 96)];
  it("fires a price alert on the bar that just closed", () => {
    expect(evaluateAlert(alert(), bars, now).hit).toBe(true);
  });
  it("does not fire twice for one cross", () => {
    expect(evaluateAlert(alert({ lastTriggeredAt: now - 30_000 }), bars, now).hit).toBe(false);
    expect(evaluateAlert(alert(), bars, now + 90_000).hit).toBe(false);
  });
  it("respects the direction and the switch", () => {
    expect(evaluateAlert(alert({ condition: "crossing-down" }), bars, now).hit).toBe(false);
    expect(evaluateAlert(alert({ enabled: false }), bars, now).hit).toBe(false);
  });
  it("evaluates RSI on the alert's timeframe", () => {
    // Falling then a jump: RSI crosses 50 upwards on the last closed bar.
    const hb: Candle[] = [];
    for (let i = 0; i < 40; i++) hb.push(bar(T - (41 - i) * 60, 100 - i, 100 - i, 100 - i, 100 - i));
    hb.push(bar(T - 60, 61, 120, 61, 120));
    hb.push(bar(T, 120, 120, 120, 120));
    const v = evaluateAlert(alert({ source: "rsi", value: 50, condition: "crossing-up", timeframe: "1m" }), hb, now);
    expect(v.hit).toBe(true);
  });
});

describe("evaluateDrawing", () => {
  it("follows a horizontal line's alert", () => {
    const d = { id: "d", symbol: "BTCUSDT", kind: "hline", price: 100, alert: { enabled: true, sound: false, direction: "cross" } } as unknown as Drawing;
    const bars = [bar(T - 120, 95, 96, 94, 95), bar(T - 60, 95, 101, 94, 96), bar(T, 96, 96, 96, 96)];
    expect(evaluateDrawing(d, bars, (T + 5) * 1000).hit).toBe(true);
  });
});

import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { fetchRestQuotes, isStreamed, quoteFromCandles } from "./quotes";

describe("quoteFromCandles", () => {
  it("prices the last close against the one before", () => {
    const q = quoteFromCandles("AAPL", [{ close: 100 }, { close: 200 }, { close: 210 }]);
    expect(q?.lastPrice).toBe(210);
    expect(q?.priceChangePercent).toBe(5);
  });
  it("reports no change with a single bar, and nothing with none", () => {
    expect(quoteFromCandles("X", [{ close: 7 }])?.priceChangePercent).toBe(0);
    expect(quoteFromCandles("X", [])).toBe(null);
  });
});

describe("isStreamed", () => {
  it("is true for exchange symbols only", () => {
    expect(isStreamed("BTCUSDT")).toBe(true);
    expect(isStreamed("BTCUSDT.P")).toBe(true);
    expect(isStreamed("BYBIT:SOLUSDT.P")).toBe(true);
    expect(isStreamed("BTCUSDT/ETHUSDT")).toBe(false);
  });
});

describe("fetchRestQuotes", () => {
  it("prices a stock with its pre-market trade and an index with its daily bars", async () => {
    const real = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      seen.push(url);
      const body = url.includes("prepost=1")
        ? { candles: [{ time: 1, open: 650, high: 652, low: 649, close: 651.6 }], prevClose: 638.94, session: "pre" }
        : { candles: [{ time: 1, close: 100 }, { time: 2, close: 101 }] };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    try {
      const qs = await fetchRestQuotes(["QQQ", "SPX"]);
      const qqq = qs.find((q) => q.symbol === "QQQ");
      expect(qqq?.lastPrice).toBe(651.6);
      expect(Math.round((qqq?.priceChangePercent ?? 0) * 100) / 100).toBe(1.98);
      expect(qs.find((q) => q.symbol === "SPX")?.priceChangePercent).toBe(1);
      expect(seen.some((u) => u.includes("symbol=%5EGSPC") && u.includes("prepost"))).toBe(false);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("falls back to the daily bars when Yahoo gives no previous close", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      const body = url.includes("prepost=1")
        ? { candles: [{ time: 1, close: 651.6 }] }
        : { candles: [{ time: 1, close: 626.53 }, { time: 2, close: 638.94 }] };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    try {
      const [q] = await fetchRestQuotes(["QQQ"]);
      expect(q.lastPrice).toBe(638.94);
    } finally {
      globalThis.fetch = real;
    }
  });
});

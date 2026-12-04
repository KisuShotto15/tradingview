import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { fetchExchangeSymbols } from "./rest";
import { describeSymbol } from "@/lib/symbols/describe";
import { isTradfiBase, tradfiCategory } from "@/lib/symbols/tradfi";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("Binance TradFi perpetuals", () => {
  it("lists TRADIFI_PERPETUAL contracts beside the crypto perps", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) =>
      String(url).includes("fapi")
        ? json({
            symbols: [
              { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", contractType: "PERPETUAL" },
              { symbol: "SPYUSDT", baseAsset: "SPY", quoteAsset: "USDT", status: "TRADING", contractType: "TRADIFI_PERPETUAL" },
              { symbol: "XAUUSDT", baseAsset: "XAU", quoteAsset: "USDT", status: "TRADING", contractType: "TRADIFI_PERPETUAL" },
              { symbol: "BTCUSDT_261225", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", contractType: "CURRENT_QUARTER" },
            ],
          })
        : json({ symbols: [{ symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING" }] })) as typeof fetch;
    try {
      const list = await fetchExchangeSymbols();
      const perps = list.filter((s) => s.symbol.endsWith(".P")).map((s) => s.symbol);
      expect(perps).toEqual(["BTCUSDT.P", "SPYUSDT.P", "XAUUSDT.P"]);
      expect(list.find((s) => s.symbol === "SPYUSDT.P")?.tradfi).toBe(true);
      expect(list.find((s) => s.symbol === "BTCUSDT.P")?.tradfi).toBe(undefined);
    } finally {
      globalThis.fetch = real;
    }
    expect(isTradfiBase("SPY")).toBe(true);
    expect(isTradfiBase("BTC")).toBe(false);
    // "US500" in the subtitle is what makes the search find the S&P 500 perp.
    expect(describeSymbol("SPYUSDT.P")).toContain("US500");
    expect(describeSymbol("BTCUSDT.P")).toBe("Bitcoin / TetherUS PERPETUAL");
    expect(tradfiCategory("SPY")).toBe("Index");
    expect(tradfiCategory("XAU")).toBe("Futures");
    expect(tradfiCategory("ZZZ")).toBe("Stock");
  });
});

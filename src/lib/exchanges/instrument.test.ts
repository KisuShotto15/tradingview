import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { mapBitgetContract, mapBybitInstrument } from "./instrument";
import { sourceMatchesExchange } from "./venue";

describe("instrument precision", () => {
  it("derives Bybit precision from tick/step size", () => {
    const i = mapBybitInstrument({
      symbol: "BTCUSDT",
      status: "Trading",
      priceFilter: { tickSize: "0.10" },
      lotSizeFilter: { qtyStep: "0.001", minOrderQty: "0.001", minNotionalValue: "5" },
    });
    expect(i.tickSize).toBe(0.1);
    expect(i.stepSize).toBe(0.001);
    expect(i.pricePrecision).toBe(1);
    expect(i.quantityPrecision).toBe(3);
    expect(i.minNotional).toBe(5);
  });

  it("derives tick and step from a Bitget contract", () => {
    const c = mapBitgetContract({
      symbol: "BTCUSDT", symbolStatus: "normal", pricePlace: "1", priceEndStep: "1",
      volumePlace: "4", sizeMultiplier: "0.0001", minTradeNum: "0.0001", minTradeUSDT: "5",
    });
    expect(c.tickSize).toBe(0.1);
    expect(c.pricePrecision).toBe(1);
    expect(c.stepSize).toBe(0.0001);
    expect(c.quantityPrecision).toBe(4);
    expect(c.status).toBe("TRADING");
    const eth = mapBitgetContract({
      symbol: "ETHUSDT", symbolStatus: "normal", pricePlace: "2", priceEndStep: "5",
      volumePlace: "2", sizeMultiplier: "0.01", minTradeNum: "0.01", minTradeUSDT: "5",
    });
    expect(eth.tickSize).toBe(0.05);
  });
});

describe("venue gating", () => {
  it("a Bitget account trades the plain Binance chart of a ticker", () => {
    expect(sourceMatchesExchange("binance", "bitget")).toBe(true);
    expect(sourceMatchesExchange("bybit", "bitget")).toBe(false);
    expect(sourceMatchesExchange("bybit", "bybit")).toBe(true);
    expect(sourceMatchesExchange("binance", "bybit")).toBe(false);
    expect(sourceMatchesExchange("yahoo", "binance")).toBe(false);
  });
});

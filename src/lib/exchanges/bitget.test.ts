import { describe, it } from "node:test";
import crypto from "node:crypto";
import { expect } from "@/test-utils/expect";
import {
  bitgetDirection,
  bitgetHoldSide,
  bitgetPreSign,
  bitgetQuery,
  bitgetSideFields,
  bitgetSign,
  decodePlanId,
  encodePlanId,
  mapBitgetContract,
  mapBitgetFuturesBalance,
  mapBitgetOrder,
  mapBitgetPlanOrder,
  mapBitgetPosition,
  mapBitgetSpotBalance,
} from "./bitget";
import { sourceMatchesExchange } from "./venue";

describe("bitget signing", () => {
  it("signs timestamp + METHOD + path + ?query + body, base64", () => {
    expect(bitgetPreSign("1700000000000", "get", "/api/v2/mix/account/accounts", "productType=USDT-FUTURES", ""))
      .toBe("1700000000000GET/api/v2/mix/account/accounts?productType=USDT-FUTURES");
    expect(bitgetPreSign("1", "POST", "/api/v2/mix/order/place-order", "", '{"a":1}'))
      .toBe('1POST/api/v2/mix/order/place-order{"a":1}');
    const expected = crypto.createHmac("sha256", "s").update("x").digest("base64");
    expect(bitgetSign("s", "x")).toBe(expected);
  });

  it("builds the query in insertion order and drops empty values", () => {
    expect(bitgetQuery({ symbol: "BTCUSDT", productType: "USDT-FUTURES", x: "" }))
      .toBe("symbol=BTCUSDT&productType=USDT-FUTURES");
  });
});

describe("bitget order sides", () => {
  it("one-way: the trading direction, reduceOnly as YES", () => {
    expect(bitgetSideFields("BUY", false, false)).toEqual({ side: "buy" });
    expect(bitgetSideFields("SELL", true, false)).toEqual({ side: "sell", reduceOnly: "YES" });
  });

  it("hedge: a close is named after the position it closes", () => {
    expect(bitgetSideFields("BUY", false, true)).toEqual({ side: "buy", tradeSide: "open" });
    expect(bitgetSideFields("SELL", false, true)).toEqual({ side: "sell", tradeSide: "open" });
    // Closing a long trades SELL and is side=buy, tradeSide=close.
    expect(bitgetSideFields("SELL", true, true)).toEqual({ side: "buy", tradeSide: "close" });
    expect(bitgetSideFields("BUY", true, true)).toEqual({ side: "sell", tradeSide: "close" });
  });

  it("reads the traded direction back from a listed order", () => {
    expect(bitgetDirection("buy")).toBe("BUY");
    expect(bitgetDirection("buy", "close", "long")).toBe("SELL");
    expect(bitgetDirection("sell", "close", "short")).toBe("BUY");
    expect(bitgetDirection("sell", "open", "short")).toBe("SELL");
  });

  it("holdSide of a TP/SL names the guarded position", () => {
    expect(bitgetHoldSide("SELL", true)).toBe("long");
    expect(bitgetHoldSide("BUY", true)).toBe("short");
    expect(bitgetHoldSide("SELL", false)).toBe("buy");
  });
});

describe("bitget mappers", () => {
  it("maps a short position with signed size and ROI over margin", () => {
    const p = mapBitgetPosition({
      symbol: "BTCUSDT", holdSide: "short", total: "0.5", openPriceAvg: "60000",
      markPrice: "59000", unrealizedPL: "500", leverage: "10", liquidationPrice: "65000",
      marginSize: "3000", marginMode: "crossed", keepMarginRate: "0.004",
    });
    expect(p.positionAmt).toBe(-0.5);
    expect(p.side).toBe("SHORT");
    expect(Math.round(p.percentage * 100) / 100).toBe(16.67);
    expect(p.marginType).toBe("cross");
    expect(p.notional).toBe(29500);
  });

  it("maps a hedge-mode close order to its traded direction and reduceOnly", () => {
    const o = mapBitgetOrder({
      orderId: "1", symbol: "BTCUSDT", size: "0.1", price: "61000", side: "buy",
      tradeSide: "close", posSide: "long", orderType: "limit", force: "post_only",
      status: "live", cTime: "1700000000000",
    }, true);
    expect(o.side).toBe("SELL");
    expect(o.reduceOnly).toBe(true);
    expect(o.type).toBe("LIMIT");
    expect(o.timeInForce).toBe("GTX");
    expect(o.status).toBe("NEW");
  });

  it("maps position TP/SL plans to reduceOnly trigger orders with a plan id", () => {
    const tp = mapBitgetPlanOrder({
      orderId: "99", symbol: "BTCUSDT", planType: "pos_profit", triggerPrice: "70000",
      side: "buy", posSide: "long", size: "",
    });
    expect(tp.type).toBe("TAKE_PROFIT_MARKET");
    expect(tp.side).toBe("SELL");
    expect(tp.reduceOnly).toBe(true);
    expect(tp.stopPrice).toBe(70000);
    expect(tp.orderId).toBe("plan:profit_loss:99");
    const sl = mapBitgetPlanOrder({
      orderId: "7", symbol: "BTCUSDT", planType: "loss_plan", triggerPrice: "50000",
      side: "sell", posSide: "short",
    });
    expect(sl.type).toBe("STOP_MARKET");
    expect(sl.side).toBe("BUY");
    const entry = mapBitgetPlanOrder({
      orderId: "8", symbol: "BTCUSDT", planType: "normal_plan", triggerPrice: "62000",
      side: "buy", tradeSide: "open", orderType: "market", size: "0.2",
    });
    expect(entry.type).toBe("STOP_MARKET");
    expect(entry.reduceOnly).toBe(false);
    expect(entry.orderId).toBe("plan:normal_plan:8");
  });

  it("round-trips plan ids and leaves plain ids alone", () => {
    expect(decodePlanId(encodePlanId("pos_loss", "123"))).toEqual({ planType: "profit_loss", orderId: "123" });
    expect(decodePlanId("123456")).toBe(null);
  });

  it("maps balances", () => {
    expect(mapBitgetFuturesBalance([{ marginCoin: "USDT", available: "80", crossedMaxAvailable: "75", accountEquity: "100" }]))
      .toEqual([{ asset: "USDT", free: 75, locked: 25 }]);
    expect(mapBitgetSpotBalance([{ coin: "btc", available: "0.1", frozen: "0.05", locked: "0" }, { coin: "eth", available: "0" }]))
      .toEqual([{ asset: "BTC", free: 0.1, locked: 0.05 }]);
  });

  it("derives tick and step from a contract", () => {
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

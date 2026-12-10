import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  accountView,
  checklistFor,
  gatesFor,
  pickAccount,
  toBalance,
  toOrder,
  toPosition,
  type ExecStatus,
} from "./exec";

const pos = {
  exchange: "binance", market: "futures", symbol: "BTCUSDT", side: "short" as const,
  size: 0.5, entry: 100_000, mark: 99_000, upnl: 500, liq: 120_000, leverage: 10,
  notional: 49_500, stop: 101_000, tp: 95_000,
};

describe("toPosition", () => {
  it("signs the size by side and carries the stop and target", () => {
    const p = toPosition(pos);
    expect(p.positionAmt).toBe(-0.5);
    expect(p.side).toBe("SHORT");
    expect(p.stopLoss).toBe(101_000);
    expect(p.takeProfit).toBe(95_000);
    expect(p.liquidationPrice).toBe(120_000);
  });

  it("reports the ROI on the margin, not the price move", () => {
    const p = toPosition(pos);
    expect(p.initialMargin).toBe(4_950);
    expect(Math.round(p.percentage * 100) / 100).toBe(10.1);
  });

  it("leaves out a stop or target the exchange does not hold", () => {
    const p = toPosition({ ...pos, stop: null, tp: null, leverage: null, liq: null });
    expect(p.stopLoss).toBe(undefined);
    expect(p.takeProfit).toBe(undefined);
    expect(p.leverage).toBe(1);
    expect(p.liquidationPrice).toBe(0);
  });
});

describe("toOrder", () => {
  const o = {
    exchange: "binance", market: "futures", symbol: "ETHUSDT", reduce: false, side: "long" as const,
    qty: 2, price: 3000, cid: "tj-1", order_id: "42", ts: 1_700_000_000, trade_id: "t1",
  };

  it("turns the position side into the order's own side", () => {
    expect(toOrder(o).side).toBe("BUY");
    expect(toOrder({ ...o, side: "short" }).side).toBe("SELL");
    // Closing a short is a buy.
    expect(toOrder({ ...o, side: "short", reduce: true }).side).toBe("BUY");
  });

  it("keeps the ids needed to cancel it", () => {
    const m = toOrder(o);
    expect(m.orderId).toBe("42");
    expect(m.tradeId).toBe("t1");
    expect(m.time).toBe(1_700_000_000_000);
    expect(m.type).toBe("LIMIT");
  });
});

describe("toBalance", () => {
  it("is the futures wallet, free and locked", () => {
    expect(toBalance({ futures_equity: 1000, futures_available: 700 })).toEqual([
      { asset: "USDT", free: 700, locked: 300 },
    ]);
    expect(toBalance(null)).toEqual([]);
  });
});

describe("pickAccount", () => {
  const accounts = [
    { exchange: "bitget", profile: "vwap" as const, equity: null },
    { exchange: "binance", profile: "swing" as const, equity: null },
  ];
  it("keeps the account asked for and falls back to the first", () => {
    expect(pickAccount(accounts, "binance")?.exchange).toBe("binance");
    expect(pickAccount(accounts, "bybit")?.exchange).toBe("bitget");
    expect(pickAccount([], "binance")).toBe(null);
  });
});

describe("accountView", () => {
  const st: ExecStatus = {
    accounts: [{ exchange: "binance", profile: "vwap", equity: { futures_equity: 500, futures_available: 400 } }],
    positions: [pos, { ...pos, exchange: "bitget" }],
    swing_positions: [{ ...pos, symbol: "SOLUSDT" }, { ...pos, market: "coinm", symbol: "BTCUSD_PERP" }],
    open_orders: [
      { exchange: "binance", market: "futures", symbol: "BTCUSDT", reduce: false, side: "long", qty: 1, price: 1, cid: null, order_id: "1", ts: null },
      { exchange: "binance", market: "futures", symbol: "BTCUSDT", reduce: true, side: "long", qty: 1, price: 2, cid: null, order_id: "2", ts: null },
      { exchange: "bitget", market: "futures", symbol: "BTCUSDT", reduce: false, side: "long", qty: 1, price: 3, cid: null, order_id: "3", ts: null },
    ],
  };

  it("takes only this exchange's USDT-M futures and its entry orders", () => {
    const v = accountView(st, "binance");
    expect(v.positions.map((p) => p.symbol)).toEqual(["BTCUSDT", "SOLUSDT"]);
    expect(v.orders.map((o) => o.orderId)).toEqual(["1"]);
    expect(v.balance[0].free).toBe(400);
    expect(v.account?.profile).toBe("vwap");
  });
});

describe("rules by strategy", () => {
  const st: ExecStatus = {
    rules: { checklist: ["VWAP reclaimed", "Volume"], swing: { checklist: ["Weekly trend"] } },
    gates: { ok: false, blocks: [{ code: "window", msg: "Closed" }] },
    swing_gates: { ok: true },
  };
  it("reads the checklist and the gates of the account's strategy", () => {
    expect(checklistFor(st, "vwap")).toEqual(["VWAP reclaimed", "Volume"]);
    expect(checklistFor(st, "swing")).toEqual(["Weekly trend"]);
    expect(checklistFor(null, "vwap")).toEqual([]);
    expect(gatesFor(st, "vwap")?.ok).toBe(false);
    expect(gatesFor(st, "swing")?.ok).toBe(true);
  });
});

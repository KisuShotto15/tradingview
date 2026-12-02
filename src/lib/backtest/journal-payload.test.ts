import test from "node:test";
import { expect } from "@/test-utils/expect";
import { openPosition, stepCandle, type CostModel } from "./engine";
import { toJournalTrade } from "./journal-payload";

const c: CostModel = { takerFee: 0.0006, makerFee: 0.0002, slippage: 0.0001 };

test("payload is a net, backtest-sourced, idempotent record", () => {
  const p = openPosition({ side: "short", price: 100, time: 10, sl: 101, tp: 98, riskUsd: 5 }, c);
  const t = stepCandle(p, { time: 20, open: 100, high: 100.5, low: 97.5, close: 98, volume: 1 }, c)!;
  const b = toJournalTrade(t, {
    id: "bt:abc", symbol: "btcusdt", timeframe: "5m", reasoning: "razon",
    confluences: ["swipe_reclaim"], errors: [], reviewNotes: "", costs: c,
    context: { price: 100, vwap: 99, sd: 1, sigma: 1, rsi6: 28, stoch_k: 5, stoch_d: 9, stoch_cross: null, band_width_pct: 6 },
  });
  expect(b.signal.sigma).toBe(1);
  expect(b.signal.band_width_pct).toBe(6);
  expect(b.id).toBe("bt:abc");
  expect(b.symbol).toBe("BTCUSDT");
  expect(b.source).toBe("backtest");
  expect(b.pnl).toBeCloseTo(t.gross - t.fees, 9);
  expect(b.fees).toBeGreaterThan(0);
  expect(b.risk_usd).toBe(5);
  expect(b.stop_price).toBe(101);
  expect(b.review_notes).toBe(null);
  expect(b.signal.exit_reason).toBe("tp");
});

import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { useBacktestStore } from "./backtest-store";

const bar = (time: number, open: number, high: number, low: number, close: number): Candle =>
  ({ time, open, high, low, close, volume: 1 });

const candles = [bar(1, 100, 101, 99, 100), bar(2, 100, 100.5, 99.5, 100), bar(3, 100, 100.2, 98.4, 98.6), bar(4, 98.6, 99, 97, 97.5)];
const base = { side: "long" as const, sl: 99, tp: 103, reasoning: "reclaim del minimo de ayer", confluences: ["swipe_reclaim"], symbol: "BTCUSDT", timeframe: "5m" };

test("backtest store: requires a reason, opens at the playhead and stops out later", () => {
  const st = useBacktestStore;
  st.getState().setSettings({ takerPct: 0, makerPct: 0, slippagePct: 0, riskUsd: 10 });
  st.getState().setCandles(candles);

  expect(st.getState().open({ ...base, reasoning: "corto", cursor: 0 })).toContain("why");
  expect(st.getState().open({ ...base, cursor: 0 })).toBe(null);
  expect(st.getState().open({ ...base, cursor: 0 })).toContain("already");

  st.getState().onCursor(1); // nothing touched yet
  expect(st.getState().position).not.toBe(null);
  st.getState().onCursor(3); // candle 2 touches the stop; candle 3 is never used
  const p = st.getState().pending!;
  expect(st.getState().position).toBe(null);
  expect(p.trade.reason).toBe("sl");
  expect(p.trade.exitTime).toBe(3);
  expect(p.trade.r).toBeCloseTo(-1, 9);
  expect(p.meta.context?.price).toBe(100); // chart readings are captured at entry
  expect(st.getState().open({ ...base, cursor: 0 })).toContain("Review");

  st.getState().clearPending();
  st.getState().onCursor(2); // stale cursor with no position is ignored
  expect(st.getState().pending).toBe(null);
});

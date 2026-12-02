import test from "node:test";
import { expect } from "@/test-utils/expect";
import type { Candle } from "@/lib/binance/types";
import { useBacktestStore } from "./backtest-store";

const bar = (time: number, open: number, high: number, low: number, close: number): Candle =>
  ({ time, open, high, low, close, volume: 1 });

const candles = [bar(1, 100, 101, 99, 100), bar(2, 100, 100.5, 99.5, 100), bar(3, 100, 100.2, 98.4, 98.6), bar(4, 98.6, 99, 97, 97.5)];
const base = { side: "long" as const, sl: 99, tp: 103, reasoning: "reclaim del minimo de ayer", confluences: ["swipe_reclaim"], symbol: "BTCUSDT", timeframe: "5m" };

test("backtest store: opens at the playhead and stops out later", () => {
  const st = useBacktestStore;
  st.getState().setSettings({ takerPct: 0, makerPct: 0, slippagePct: 0, riskUsd: 10 });
  st.getState().setCandles(candles);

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
  expect(st.getState().open({ ...base, cursor: 0 })).toContain("Review");

  st.getState().clearPending();
  st.getState().onCursor(2); // stale cursor with no position is ignored
  expect(st.getState().pending).toBe(null);
});

test("backtest store: a dragged draft becomes a limit that fills, then hits its target", () => {
  const st = useBacktestStore;
  st.getState().clearPending();
  st.getState().reset();
  st.getState().setSettings({ takerPct: 0, makerPct: 0, slippagePct: 0, riskUsd: 10 });
  const bars = [
    bar(1, 100, 101, 99, 100),
    bar(2, 100, 100.5, 99.6, 100), // does not reach the 99.5 limit
    bar(3, 100, 100.2, 99.4, 99.8), // fills at 99.5
    bar(4, 99.8, 101.6, 99.7, 101.5), // reaches the 101.5 target
  ];
  st.getState().setCandles(bars);

  st.getState().startDraft("long", 0);
  const d = st.getState().draft!;
  expect(d.market).toBe(true);
  expect(d.sl < 100 && (d.tp as number) > 100).toBe(true);

  st.getState().moveLevel("entry", 99.5);
  st.getState().moveLevel("sl", 98.5);
  st.getState().moveLevel("tp", 101.5);
  expect(st.getState().draft!.market).toBe(false);
  expect(st.getState().placeDraft({ cursor: 0, symbol: "BTCUSDT", timeframe: "5m" })).toBe(null);
  expect(st.getState().working!.type).toBe("limit");
  expect(st.getState().draft).toBe(null);

  st.getState().onCursor(1);
  expect(st.getState().working).not.toBe(null);
  st.getState().onCursor(2);
  const p = st.getState().position!;
  expect(p.entry).toBe(99.5);
  expect(p.size).toBeCloseTo(10, 9);

  st.getState().onCursor(3);
  const t = st.getState().pending!.trade;
  expect(t.reason).toBe("tp");
  expect(t.r).toBeCloseTo(2, 9);
});

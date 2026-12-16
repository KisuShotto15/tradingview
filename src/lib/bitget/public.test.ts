import { afterEach, test } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  bitgetGranularity,
  bitgetSymbol,
  fetchBitgetKlines,
  fetchBitgetTickers24h,
  parseBitgetCandles,
} from "@/lib/bitget/public";
import { parseBitgetTrades } from "@/lib/bitget/ws";
import { resolveSource } from "@/lib/symbols/source";
import { cleanSym, isPerp } from "@/lib/binance/rest";
import { stripExchangePrefix } from "@/lib/symbols/prefix";
import { accountShowsOnSymbol, sourceMatchesExchange } from "@/lib/exchanges/venue";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const row = (sec: number, close = 1) => [String(sec * 1000), "1", "2", "0.5", String(close), "3", "9"];
const ok = (data: unknown) => new Response(JSON.stringify({ code: "00000", msg: "success", data }));

test("bitgetGranularity maps timeframes, daily and longer on the UTC day", () => {
  expect(bitgetGranularity("1m")).toBe("1m");
  expect(bitgetGranularity("1h")).toBe("1H");
  expect(bitgetGranularity("4h")).toBe("4H");
  expect(bitgetGranularity("6h")).toBe("6Hutc");
  expect(bitgetGranularity("1d")).toBe("1Dutc");
  expect(bitgetGranularity("1w")).toBe("1Wutc");
  expect(bitgetGranularity("1M")).toBe("1Mutc");
  // No 8h on Bitget: the nearest lower one, as on Bybit.
  expect(bitgetGranularity("8h")).toBe("4H");
});

test("the BITGET: prefix routes to Bitget and is stripped for every API call", () => {
  expect(bitgetSymbol("BITGET:SOLUSDT.P")).toBe("SOLUSDT");
  expect(stripExchangePrefix("bitget:solusdt.p")).toBe("SOLUSDT.P");
  expect(cleanSym("BITGET:SOLUSDT.P")).toBe("SOLUSDT");
  expect(isPerp("BITGET:SOLUSDT.P")).toBe(true);
  const src = resolveSource("BITGET:SOLUSDT.P");
  expect(src.kind).toBe("bitget");
  if (src.kind === "bitget") expect(src.providerSymbol).toBe("SOLUSDT");
  // The plain ticker stays on Binance, the BYBIT: one on Bybit.
  expect(resolveSource("SOLUSDT.P").kind).toBe("binance");
  expect(resolveSource("BYBIT:SOLUSDT.P").kind).toBe("bybit");
});

test("a Bitget account trades both its own chart and the Binance one", () => {
  expect(sourceMatchesExchange("bitget", "bitget")).toBe(true);
  expect(sourceMatchesExchange("binance", "bitget")).toBe(true);
  expect(sourceMatchesExchange("bitget", "binance")).toBe(false);
  expect(sourceMatchesExchange("bitget", "bybit")).toBe(false);
});

test("account positions show only on the venue's own perpetual chart", () => {
  expect(accountShowsOnSymbol("bitget", "BITGET:BTCUSDT.P", "bitget")).toBe(true);
  expect(accountShowsOnSymbol("binance", "BTCUSDT.P", "bitget")).toBe(false);
  expect(accountShowsOnSymbol("binance", "BTCUSDT", "bitget")).toBe(false);
  expect(accountShowsOnSymbol("binance", "BTCUSDT.P", "binance")).toBe(true);
  expect(accountShowsOnSymbol("binance", "BTCUSDT", "binance")).toBe(false);
  expect(accountShowsOnSymbol("bybit", "BYBIT:BTCUSDT.P", "bybit")).toBe(true);
  expect(accountShowsOnSymbol("bitget", "BITGET:BTCUSDT.P", "bybit")).toBe(false);
});

test("parseBitgetCandles sorts oldest first and drops a duplicated boundary bar", () => {
  const out = parseBitgetCandles([row(120), row(60), row(120)]);
  expect(out.map((c) => c.time)).toEqual([60, 120]);
  expect(out[0]).toEqual({ time: 60, open: 1, high: 2, low: 0.5, close: 1, volume: 3 });
});

test("trades arrive newest first and are handed over oldest first", () => {
  const out = parseBitgetTrades([
    { ts: "3000", price: "3", size: "1" },
    { ts: "1000", price: "1", size: "1" },
    { ts: "2000", price: "2", size: "1" },
  ]);
  expect(out.map((t) => t.price)).toEqual([1, 2, 3]);
  expect(out[2].time).toBe(3);
});

test("fetchBitgetKlines pages back through history-candles past the recent window", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    if (u.pathname.endsWith("/candles")) {
      // The recent endpoint only reaches back 3 bars here.
      return ok([row(1000), row(1060), row(1120)]);
    }
    const end = Number(u.searchParams.get("endTime")) / 1000;
    // A history page holds two bars, whatever was asked.
    const limit = Math.min(2, Number(u.searchParams.get("limit")));
    const rows = [];
    for (let i = 1; i <= limit; i++) {
      const t = Math.round(end) - i * 60;
      if (t >= 700) rows.push(row(t));
    }
    return ok(rows);
  }) as typeof fetch;
  const bars = await fetchBitgetKlines("BITGET:BTCUSDT.P", "1m", 8);
  expect(bars.map((b) => b.time)).toEqual([700, 760, 820, 880, 940, 1000, 1060, 1120]);
  expect(calls[0].includes("symbol=BTCUSDT")).toBe(true);
  expect(calls[0].includes("granularity=1m")).toBe(true);
  expect(calls.slice(1).every((c) => c.includes("history-candles"))).toBe(true);
  // One page to learn the page size, then the rest together.
  expect(calls.length).toBe(4);
});

test("fetchBitgetKlines with an end only returns bars up to it", async () => {
  globalThis.fetch = (async () => ok([row(60), row(120), row(180)])) as typeof fetch;
  const bars = await fetchBitgetKlines("BTCUSDT", "1m", 2, 150_000);
  expect(bars.map((b) => b.time)).toEqual([60, 120]);
});

test("fetchBitgetTickers24h keys rows by the caller's exact ticker", async () => {
  globalThis.fetch = (async () =>
    ok([
      { symbol: "SOLUSDT", lastPr: "150", change24h: "0.0123", open24h: "148", high24h: "1", low24h: "1", baseVolume: "1", quoteVolume: "1" },
      { symbol: "ETHUSDT", lastPr: "2000", change24h: "-0.01", open24h: "1", high24h: "1", low24h: "1", baseVolume: "1", quoteVolume: "1" },
    ])) as typeof fetch;
  const out = await fetchBitgetTickers24h(["BITGET:SOLUSDT.P"]);
  expect(out.length).toBe(1);
  expect(out[0].symbol).toBe("BITGET:SOLUSDT.P");
  expect(out[0].lastPrice).toBe(150);
  expect(Math.abs(out[0].priceChangePercent - 1.23) < 1e-9).toBe(true);
});

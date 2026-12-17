import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { cleanYahooIntraday, nySession, type YahooBar } from "./yahoo-clean";

// 2026-12-03 14:30 UTC = 09:30 New York.
const OPEN = Date.UTC(2026, 11, 3, 14, 30) / 1000;
const bar = (i: number, volume: number, flat = false, start = OPEN): YahooBar => ({
  time: start + i * 300,
  open: 100,
  high: flat ? 100 : 101,
  low: flat ? 100 : 99,
  close: 100,
  volume,
});

test("a running total after a zero-volume bar is split back into the two bars", () => {
  const bars = [bar(0, 1000), bar(1, 500), bar(2, 0), bar(3, 1500 + 400)];
  const out = cleanYahooIntraday(bars);
  expect(out.map((b) => b.volume)).toEqual([1000, 500, 200, 200]);
});

test("ordinary bars and a genuine quiet bar are left alone", () => {
  const bars = [bar(0, 1000), bar(1, 0), bar(2, 300)];
  expect(cleanYahooIntraday(bars).map((b) => b.volume)).toEqual([1000, 0, 300]);
});

test("the cumulative count restarts each session", () => {
  const next = OPEN + 86400;
  const bars = [bar(0, 5000), bar(1, 5000), bar(0, 800, false, next), bar(1, 0, false, next), bar(2, 900, false, next)];
  expect(cleanYahooIntraday(bars).map((b) => b.volume)).toEqual([5000, 5000, 800, 50, 50]);
});

test("indices with no volume at all are untouched", () => {
  const bars = [bar(0, 0), bar(1, 0), bar(2, 0)];
  expect(cleanYahooIntraday(bars).map((b) => b.volume)).toEqual([0, 0, 0]);
});

test("the flat 16:00 closing print at a session's end is dropped", () => {
  const bars = [bar(77, 3_000_000), bar(78, 0, true)]; // 15:55 and 16:00 NY
  const out = cleanYahooIntraday(bars);
  expect(out.length).toBe(1);
  expect(out[0].time).toBe(bars[0].time);
});

test("the input is not mutated", () => {
  const bars = [bar(0, 1000), bar(1, 0), bar(2, 1300)];
  cleanYahooIntraday(bars);
  expect(bars[2].volume).toBe(1300);
});

test("nySession reads the session from the bar's New York time", () => {
  expect(nySession(OPEN - 300)).toBe("pre"); // 09:25
  expect(nySession(OPEN)).toBe("regular"); // 09:30
  expect(nySession(OPEN + 77 * 300)).toBe("regular"); // 15:55
  expect(nySession(OPEN + 78 * 300)).toBe("post"); // 16:00
  // 19:55 New York is still the evening's post-market, not the next pre-market.
  expect(nySession(Date.UTC(2026, 11, 4, 0, 55) / 1000)).toBe("post");
  // Summer time: 13:30 UTC is the open in July.
  expect(nySession(Date.UTC(2026, 6, 15, 13, 25) / 1000)).toBe("pre");
  expect(nySession(Date.UTC(2026, 6, 15, 13, 30) / 1000)).toBe("regular");
});

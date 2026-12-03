import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { msToNextUtcDay, openForNow, pctFromOpen, utcDayStartSec } from "./day-pct";

test("percent is measured from the day's open", () => {
  expect(pctFromOpen(110, 100, 7)).toBe(10);
  expect(pctFromOpen(90, 100, 7)).toBe(-10);
});

test("falls back to the exchange figure without a usable open", () => {
  expect(pctFromOpen(110, undefined, 7)).toBe(7);
  expect(pctFromOpen(110, 0, 7)).toBe(7);
  expect(pctFromOpen(NaN, 100, 7)).toBe(7);
});

test("UTC day boundaries", () => {
  const t = Date.parse("2026-12-02T13:30:00Z");
  expect(utcDayStartSec(t)).toBe(Date.parse("2026-12-02T00:00:00Z") / 1000);
  expect(msToNextUtcDay(t)).toBe(Date.parse("2026-12-03T00:00:00Z") - t);
  expect(msToNextUtcDay(Date.parse("2026-12-03T00:00:00Z"))).toBe(86_400_000);
});

test("an open from a day that has ended is never used", () => {
  const day = utcDayStartSec(Date.UTC(2026, 11, 2, 23, 59));
  const stamp = { day, opens: new Map([["BTCUSDT", 100]]) };
  expect(openForNow(stamp, "BTCUSDT", Date.UTC(2026, 11, 2, 23, 59, 59))).toBe(100);
  expect(openForNow(stamp, "BTCUSDT", Date.UTC(2026, 11, 3, 0, 0, 1))).toBe(undefined);
});

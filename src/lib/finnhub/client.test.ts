import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { isFinnhubSymbol, pctFromPrevClose } from "./client";

test("a stock qualifies for Finnhub, an index or a crypto pair does not", () => {
  expect(isFinnhubSymbol("AAPL")).toBe(true);
  expect(isFinnhubSymbol("BTCUSDT")).toBe(false);
  expect(isFinnhubSymbol("BYBIT:SOLUSDT.P")).toBe(false);
});

test("change is measured against the previous close", () => {
  expect(pctFromPrevClose(110, 100)).toBe(10);
  expect(pctFromPrevClose(90, 100)).toBe(-10);
  expect(pctFromPrevClose(5, 0)).toBe(0);
});

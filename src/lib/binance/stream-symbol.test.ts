import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { symbolMatchesStream } from "./stream-symbol";

test("a frame of the stream's own symbol passes", () => {
  expect(symbolMatchesStream({ stream: "btcusdt@aggTrade", data: { s: "BTCUSDT", p: "47600" } })).toBe(true);
  expect(symbolMatchesStream({ stream: "btcusdt@kline_5m", data: { s: "BTCUSDT" } })).toBe(true);
});

test("a frame of another symbol is refused", () => {
  expect(symbolMatchesStream({ stream: "btcusdt@aggTrade", data: { s: "ETHUSDT", p: "1471" } })).toBe(false);
});

test("a frame without a symbol field is let through", () => {
  expect(symbolMatchesStream({ stream: "btcusdt@bookTicker", data: { b: "1", a: "2" } })).toBe(true);
  expect(symbolMatchesStream({ stream: "btcusdt@miniTicker", data: {} })).toBe(true);
});

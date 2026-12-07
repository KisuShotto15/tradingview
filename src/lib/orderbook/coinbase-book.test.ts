import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { CoinbaseBook, coinbaseProductFor } from "./coinbase-book";

test("loads the snapshot and applies batched changes; size 0 removes a level", () => {
  const b = new CoinbaseBook();
  b.handle({ type: "l2update", product_id: "BTC-USD", changes: [["buy", "1", "1"]] });
  expect(b.ready).toBe(false);
  expect(b.bids.size).toBe(0);
  b.handle({ type: "snapshot", product_id: "BTC-USD", bids: [["99.5", "2"], ["98", "1"]], asks: [["101", "3"]] });
  expect(b.ready).toBe(true);
  b.handle({ type: "l2update", product_id: "BTC-USD", changes: [["buy", "98", "0"], ["sell", "102", "4"], ["buy", "99.5", "5"]] });
  expect([...b.bids]).toEqual([[99.5, 5]]);
  expect(b.asks.get(102)).toBe(4);
  b.handle({ type: "heartbeat" });
  b.reset();
  expect(b.ready).toBe(false);
  expect(b.asks.size).toBe(0);
});

test("only BTC is combined, with Coinbase's USD book", () => {
  expect(coinbaseProductFor("BTCUSDT")).toBe("BTC-USD");
  expect(coinbaseProductFor("ETHUSDT")).toBe(null);
});

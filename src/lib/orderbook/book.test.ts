import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { LocalBook } from "./book";

const snap = { lastUpdateId: 100, bids: [["99", "1"], ["98", "2"]] as [string, string][], asks: [["101", "3"]] as [string, string][] };

test("drops events the snapshot already holds, bridges the first, then needs contiguous ids", () => {
  const b = new LocalBook();
  b.loadSnapshot(snap);
  expect(b.apply({ U: 90, u: 100, b: [["99", "9"]], a: [] })).toBe("stale");
  expect(b.bids.get(99)).toBe(1);
  expect(b.apply({ U: 95, u: 105, b: [["99", "0"], ["97", "4"]], a: [["102", "5"]] })).toBe("applied");
  expect(b.bids.has(99)).toBe(false);
  expect(b.bids.get(97)).toBe(4);
  expect(b.asks.get(102)).toBe(5);
  expect(b.apply({ U: 106, u: 110, b: [], a: [["101", "0"]] })).toBe("applied");
  expect(b.bestAsk()).toBe(102);
  expect(b.bestBid()).toBe(98);
  // A hole: 111..114 never arrived.
  expect(b.apply({ U: 115, u: 120, b: [], a: [] })).toBe("gap");
});

test("a first event that starts past the snapshot is a gap", () => {
  const b = new LocalBook();
  b.loadSnapshot(snap);
  expect(b.apply({ U: 102, u: 105, b: [], a: [] })).toBe("gap");
});

test("nothing applies before a snapshot", () => {
  const b = new LocalBook();
  expect(b.apply({ U: 1, u: 2, b: [], a: [] })).toBe("gap");
});

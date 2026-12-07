import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  SERVER_SPAN_MS,
  appendServerRows,
  mergeHistory,
  parseBinanceDepth,
  parseCoinbaseBook,
  serverColumns,
  snapshotOf,
  type ServerRow,
} from "./server-history";
import { joinRuns } from "./walls";

test("parses both exchanges' books", () => {
  expect(parseBinanceDepth({ bids: [["100.5", "2"]], asks: [["101", "3"]] })).toEqual({ bids: [100.5, 2], asks: [101, 3] });
  expect(parseCoinbaseBook({ pricebook: { bids: [{ price: "99", size: "1.5" }], asks: [] } })).toEqual({ bids: [99, 1.5], asks: [] });
  expect(parseCoinbaseBook({})).toEqual({ bids: [], asks: [] });
});

test("a snapshot keeps $10 buckets of at least the floor, near the mid", () => {
  const s = snapshotOf({
    bids: [59_999, 1, 59_505, 6, 59_501, 5, 0.01, 11_379, NaN, 50],
    asks: [60_001, 1, 60_605, 40, 200_000, 900],
  });
  expect(s.mid).toBe(60_000);
  expect(s.bids).toEqual([59_500, 11]);
  expect(s.asks).toEqual([60_600, 40]);
});

const M = SERVER_SPAN_MS;
const row = (t: number, exchange: string, bids: number[], asks: number[] = []): ServerRow => ({ t, exchange, bids, asks });

test("a bucket counts for the least it held in two snapshots a minute apart", () => {
  const rows = [
    row(0, "binance", [59_500, 300, 59_000, 50]),
    row(M, "binance", [59_500, 280, 58_000, 90]), // 59000 pulled, 58000 new: neither counts
    row(2 * M, "binance", [59_500, 320, 58_000, 95]),
  ];
  const cols = serverColumns(rows, new Set(["binance"]));
  expect(cols.map((c) => c.t)).toEqual([M, 2 * M]);
  expect(cols[0].bids).toEqual([59_500, 280]);
  expect(cols[1].bids).toEqual([59_500, 280, 58_000, 90]);
  expect(cols[0].span).toBe(M);
});

test("a snapshot after a gap has no predecessor and counts for nothing", () => {
  const cols = serverColumns([row(0, "binance", [1, 50]), row(5 * M, "binance", [1, 50])], new Set(["binance"]));
  expect(cols).toEqual([]);
});

test("exchanges are summed per minute, and only the ones asked for", () => {
  const rows = [
    row(0, "binance", [59_500, 300]),
    row(M, "binance", [59_500, 300]),
    row(0, "coinbase", [59_500, 250]),
    row(M, "coinbase", [59_500, 250]),
  ];
  expect(serverColumns(rows, new Set(["binance", "coinbase"]))[0].bids).toEqual([59_500, 550]);
  expect(serverColumns(rows, new Set(["binance"]))[0].bids).toEqual([59_500, 300]);
});

test("the device's own columns replace the server's where it was recording", () => {
  const server = [0, M, 2 * M, 3 * M, 10 * M].map((t) => ({ t, bids: [1, 1], asks: [], span: M }));
  const local = [2 * M + 10_000, 2 * M + 20_000].map((t) => ({ t, bids: [2, 2], asks: [] }));
  const merged = mergeHistory(local, server);
  // M is 70s from the first local column: kept. 3M is 40s from the last: dropped.
  expect(merged.map((c) => c.t)).toEqual([0, M, 2 * M + 10_000, 2 * M + 20_000, 10 * M]);
  expect(mergeHistory(local, [])).toBe(local);
});

test("server columns a minute apart are recorded time, so a pulled wall still ends", () => {
  // Present, then absent for three minutes, then back: two blocks, not one.
  const cols = [0, 1, 2, 3, 4, 5].map((i) => ({
    t: i * M,
    x0: i * 10,
    x1: i * 10 + 10,
    cells: i === 0 || i === 1 || i === 5 ? [[100, 300] as [number, number]] : [],
    span: M,
  }));
  const runs = joinRuns(cols, 90_000, 30_000);
  expect(runs.length).toBe(2);
  // Missing one minute is bridged.
  const one = cols.map((c, i) => ({ ...c, cells: i === 2 ? [] : [[100, 300] as [number, number]] }));
  expect(joinRuns(one, 90_000, 30_000).length).toBe(1);
});

test("appendServerRows adds a fresh batch, de-duplicated by exchange and minute, and drops old rows", () => {
  const row = (t: number, exchange: string, q = 1): ServerRow => ({ t, exchange, bids: [100, q], asks: [] });
  const held = [row(60_000, "binance"), row(60_000, "coinbase"), row(120_000, "binance", 1)];
  const fresh = [row(120_000, "binance", 5), row(180_000, "coinbase"), row(180_000, "binance")];
  const out = appendServerRows(held, fresh, 100_000);
  expect(out.map((r) => `${r.t}:${r.exchange}`)).toEqual(["120000:binance", "180000:binance", "180000:coinbase"]);
  expect(out[0].bids[1]).toBe(5);
});

test("serverColumns: a column carries the prices every snapshot behind it reached", () => {
  const rows: ServerRow[] = [
    { t: 0, exchange: "binance", bids: [45_000, 20, 46_000, 30], asks: [48_800, 15] },
    { t: 60_000, exchange: "binance", bids: [44_900, 20, 46_000, 30], asks: [48_900, 15] },
    { t: 0, exchange: "coinbase", bids: [45_200, 12], asks: [49_400, 11] },
    { t: 60_000, exchange: "coinbase", bids: [45_100, 12], asks: [49_300, 11] },
  ];
  const [col] = serverColumns(rows, new Set(["binance", "coinbase"]));
  expect(col.lo).toBe(45_200);
  expect(col.hi).toBe(48_800);
});

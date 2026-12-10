import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { mergeWatchlists, stampChangedLists, type SyncList } from "./sync";

const list = (id: string, name: string, syms: string[] = []): SyncList => ({
  id,
  name,
  items: syms.map((s, i) => ({ id: `${id}-${i}`, type: "symbol" as const, value: s })),
});

test("lists made on another device appear here, and this device keeps its own", () => {
  const out = mergeWatchlists(
    { lists: [list("d1", "Default", ["BTCUSDT"]), list("x", "Local only")], activeId: "d1", deleted: [] },
    { lists: [list("d2", "Default", ["ETHUSDT"]), list("c", "Crypto"), list("s", "Stocks")], activeId: "s" },
  );
  expect(out.lists.map((l) => l.name)).toEqual(["Default", "Crypto", "Stocks", "Local only"]);
});

test("two devices' Default lists are one list, and with no stamps the cloud's copy wins", () => {
  const out = mergeWatchlists(
    { lists: [list("d1", "Default", ["BTCUSDT"])], activeId: "d1", deleted: [] },
    { lists: [list("d2", "default", ["ETHUSDT"])], activeId: "d2" },
  );
  expect(out.lists.length).toBe(1);
  expect(out.lists[0].items[0].value).toBe("ETHUSDT");
  // The active list follows the merge to the cloud's id.
  expect(out.activeId).toBe("d2");
});

test("a list deleted on one device does not come back from the other", () => {
  const out = mergeWatchlists(
    { lists: [list("a", "A"), list("b", "B")], activeId: "b", deleted: [] },
    { lists: [list("a", "A")], activeId: "a", deleted: ["b"] },
  );
  expect(out.lists.map((l) => l.id)).toEqual(["a"]);
  expect(out.activeId).toBe("a");
  expect(out.deleted).toEqual(["b"]);
});

test("no cloud copy leaves this device alone", () => {
  const local = { lists: [list("a", "A")], activeId: "a", deleted: [] };
  expect(mergeWatchlists(local, null)).toEqual(local);
  expect(mergeWatchlists(local, { lists: [] })).toEqual(local);
});

test("the copy edited last wins, whichever device it is on", () => {
  // Added a Bitget perp here; the cloud still holds the copy a desktop left
  // open wrote back before that.
  const mine = { ...list("d1", "Default", ["BTCUSDT", "BITGET:XYZUSDT.P"]), updatedAt: 200 };
  const stale = { ...list("d1", "Default", ["BTCUSDT"]), updatedAt: 100 };
  const out = mergeWatchlists({ lists: [mine], activeId: "d1", deleted: [] }, { lists: [stale], activeId: "d1" });
  expect(out.lists[0].items.map((i) => i.value)).toEqual(["BTCUSDT", "BITGET:XYZUSDT.P"]);
  // And the other way round: the stale device takes the newer cloud copy.
  const back = mergeWatchlists({ lists: [stale], activeId: "d1", deleted: [] }, { lists: [mine], activeId: "d1" });
  expect(back.lists[0].items.map((i) => i.value)).toEqual(["BTCUSDT", "BITGET:XYZUSDT.P"]);
});

test("a newer local list matched by name keeps the cloud's id", () => {
  const out = mergeWatchlists(
    { lists: [{ ...list("d1", "Default", ["SOLUSDT"]), updatedAt: 9 }], activeId: "d1", deleted: [] },
    { lists: [{ ...list("d2", "Default", ["ETHUSDT"]), updatedAt: 1 }], activeId: "d2" },
  );
  expect(out.lists.length).toBe(1);
  expect(out.lists[0].id).toBe("d2");
  expect(out.lists[0].items[0].value).toBe("SOLUSDT");
  expect(out.activeId).toBe("d2");
});

test("only lists a local edit changed are stamped", () => {
  const a = list("a", "A", ["BTCUSDT"]);
  const b = { ...list("b", "B"), updatedAt: 5 };
  const edited = { ...a, items: [...a.items, { id: "x", type: "symbol" as const, value: "ETHUSDT" }] };
  const out = stampChangedLists([a, b], [edited, b], 42);
  expect(out?.[0].updatedAt).toBe(42);
  expect(out?.[1]).toBe(b);
  // A list arriving with a stamp of its own (from the cloud) is left alone.
  expect(stampChangedLists([a], [{ ...a, updatedAt: 7 }], 42)).toBe(null);
  // Nothing changed.
  expect(stampChangedLists([a, b], [a, b], 42)).toBe(null);
  // A new list is stamped.
  expect(stampChangedLists([a], [a, list("c", "C")], 42)?.[1].updatedAt).toBe(42);
});

import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { mergeWatchlists } from "./sync";

const list = (id: string, name: string, syms: string[] = []) => ({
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

test("two devices' Default lists are one list, and the cloud's copy wins", () => {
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

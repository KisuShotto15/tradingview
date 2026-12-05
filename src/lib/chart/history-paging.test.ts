import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { keepOlderHistory, prependOlder, shouldPage } from "./history-paging";

const bars = (...times: number[]) => times.map((time) => ({ time, v: time }));
const times = (a: { time: number }[]) => a.map((c) => c.time);

describe("shouldPage", () => {
  it("pages near the first bar, not past the cap", () => {
    expect(shouldPage(10, 1000)).toBe(true);
    expect(shouldPage(-30, 1000)).toBe(true);
    expect(shouldPage(200, 1000)).toBe(false);
    expect(shouldPage(10, 5000)).toBe(false);
    expect(shouldPage(10, 0)).toBe(false);
    expect(shouldPage(NaN, 1000)).toBe(false);
  });
});

describe("prependOlder", () => {
  it("puts older bars first and drops the duplicated boundary", () => {
    expect(times(prependOlder(bars(5, 6, 7), bars(2, 3, 4, 5)))).toEqual([2, 3, 4, 5, 6, 7]);
  });
  it("returns the same array when nothing older came back", () => {
    const cur = bars(5, 6);
    expect(prependOlder(cur, bars(5, 6))).toBe(cur);
  });
});

describe("keepOlderHistory", () => {
  it("keeps the paged history under a refetch of the latest bars", () => {
    const cur = bars(1, 2, 3, 4, 5, 6);
    const fresh = bars(4, 5, 6, 7);
    expect(times(keepOlderHistory(cur, fresh))).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("takes the refetch's values for the bars both hold", () => {
    const fresh = [{ time: 3, v: 99 }];
    expect(keepOlderHistory(bars(1, 2, 3), fresh)[2].v).toBe(99);
  });
  it("does not join across a gap", () => {
    const fresh = bars(10, 11);
    expect(keepOlderHistory(bars(1, 2, 3), fresh)).toBe(fresh);
    expect(keepOlderHistory(bars(1, 2, 3, 12), fresh)).toBe(fresh);
  });
  it("leaves a refetch that already reaches further back alone", () => {
    const fresh = bars(1, 2, 3);
    expect(keepOlderHistory(bars(2, 3), fresh)).toBe(fresh);
  });
});

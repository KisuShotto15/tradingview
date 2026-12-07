import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  StableTracker,
  autoMaxQty,
  BLUE_QTY,
  wallColor,
  bucketizeNear,
  mergeBuckets,
  joinRuns,
  bucketOf,
  bucketize,
  columnCells,
  displayStep,
  intensity,
  logicalAt,
  pruneColumns,
  qtyLabel,
  toColumn,
} from "./walls";

test("buckets by the lower edge", () => {
  expect(bucketOf(48009.99, 10)).toBe(48000);
  expect(bucketOf(48010, 10)).toBe(48010);
  const m = bucketize(new Map([[48001, 1], [48009, 2], [48011, 4]]), 10);
  expect(m.get(48000)).toBe(3);
  expect(m.get(48010)).toBe(4);
});

test("display step grows by 1-2-5 until a row is tall enough", () => {
  expect(displayStep(10, 1, 3)).toBe(10);
  expect(displayStep(10, 0.2, 3)).toBe(20);
  expect(displayStep(10, 0.05, 3)).toBe(100);
  expect(displayStep(10, 0.004, 3)).toBe(1000);
});

test("an order counts only after resting the whole window, and only what stayed", () => {
  const tr = new StableTracker(5000);
  for (let t = 0; t <= 4000; t += 1000) tr.sample(t, new Map([[100, 80]]));
  expect(tr.stable(4000).has(100)).toBe(false);
  tr.sample(5000, new Map([[100, 80]]));
  expect(tr.stable(5000).get(100)).toBe(80);
  // Half of it pulled: counts at once at the lower size.
  tr.sample(6000, new Map([[100, 40]]));
  expect(tr.stable(6000).get(100)).toBe(40);
  // Refilled: the window still remembers 40.
  tr.sample(7000, new Map([[100, 90]]));
  expect(tr.stable(7000).get(100)).toBe(40);
  for (let t = 8000; t <= 12000; t += 1000) tr.sample(t, new Map([[100, 90]]));
  expect(tr.stable(12000).get(100)).toBe(90);
});

test("a flashed order never shows, and an emptied bucket starts over", () => {
  const tr = new StableTracker(3000);
  tr.sample(0, new Map([[100, 10]]));
  tr.sample(1000, new Map([[100, 10], [200, 999]]));
  tr.sample(2000, new Map([[100, 10]]));
  tr.sample(3000, new Map([[100, 10]]));
  expect(tr.stable(3000).has(200)).toBe(false);
  expect(tr.stable(3000).get(100)).toBe(10);
  tr.sample(4000, new Map());
  tr.sample(5000, new Map([[100, 10]]));
  expect(tr.stable(5000).has(100)).toBe(false);
});

test("columns keep the floor and cells sum only walls", () => {
  const col = toColumn(1, new Map([[48000, 60], [47990, 5], [47980, 70]]), new Map([[48100, 600]]), 10);
  expect(col.bids).toEqual([48000, 60, 47980, 70]);
  const cells = columnCells(col, 50, 50);
  expect(cells.get(47950)).toBe(70);
  expect(cells.get(48000)).toBe(60);
  expect(cells.get(48100)).toBe(600);
  // Raising the threshold drops the smaller walls.
  expect([...columnCells(col, 50, 100).keys()]).toEqual([48100]);
});

test("colour intensity is logarithmic between the two sizes", () => {
  expect(intensity(50, 50, 500)).toBe(0);
  expect(intensity(500, 50, 500)).toBe(1);
  expect(Math.abs(intensity(158.11, 50, 500) - 0.5) < 0.001).toBe(true);
});

test("labels", () => {
  expect(qtyLabel(787.4)).toBe("787");
  expect(qtyLabel(1530)).toBe("1.5k");
  expect(qtyLabel(23000)).toBe("23k");
});

test("prune drops old columns only", () => {
  const cols = [{ t: 1, bids: [], asks: [] }, { t: 5, bids: [], asks: [] }];
  expect(pruneColumns(cols, 10, 6).map((c) => c.t)).toEqual([5]);
});

test("a time maps into its bar, and past the last bar extrapolates", () => {
  const bars = [0, 60, 120];
  expect(logicalAt(bars, 60, -1000)).toBe(null);
  expect(logicalAt(bars, 60, 0)).toBe(-0.5);
  expect(logicalAt(bars, 60, 90_000)).toBe(1);
  expect(logicalAt(bars, 60, 240_000)).toBe(3.5);
  // A hole in the bars: stays at the end of its bar.
  expect(logicalAt([0, 600], 60, 300_000)).toBe(0.5);
});

  const col = (t: number, cells: Array<[number, number]>) => ({ t, x0: t / 10, x1: t / 10 + 1, cells });

  test("joinRuns: keeps one block while the size moves and across short absences", () => {
    const runs = joinRuns(
      [col(0, [[100, 200]]), col(10, [[100, 320]]), col(20, []), col(30, [[100, 210]]), col(40, [[100, 400]])],
      30,
    );
    expect(runs.length).toBe(1);
    expect(runs[0].x0).toBe(0);
    expect(runs[0].x1).toBe(5);
    expect(runs[0].qLast).toBe(400);
    expect(runs[0].q).toBeCloseTo((200 + 320 + 210 + 400) / 4, 6);
  });

  test("joinRuns: ends the block after a longer absence", () => {
    const runs = joinRuns([col(0, [[100, 200]]), col(10, []), col(20, []), col(30, [[100, 200]])], 15);
    expect(runs.length).toBe(2);
    expect(runs[0].x1).toBe(1);
    expect(runs[1].x0).toBe(3);
  });

  test("joinRuns: keeps each bucket apart", () => {
    const runs = joinRuns([col(0, [[100, 200], [110, 90]]), col(10, [[100, 200]])], 15);
    expect(runs.map((r) => r.b).sort()).toEqual([100, 110]);
  });

test("joinRuns: a stretch with nothing recorded does not end a wall", () => {
  const col = (t: number, cells: Array<[number, number]>) => ({ t, x0: t / 10, x1: t / 10 + 1, cells });
  // Recording stopped from 20 to 500 (noDataMs 30): the wall is there on both sides.
  const runs = joinRuns([col(0, [[100, 200]]), col(10, [[100, 200]]), col(500, [[100, 210]]), col(510, [[100, 220]])], 15, 30);
  expect(runs.length).toBe(1);
  expect(runs[0].x1).toBe(52);
});

test("joinRuns: recorded absence still ends a wall", () => {
  const col = (t: number, cells: Array<[number, number]>) => ({ t, x0: t / 10, x1: t / 10 + 1, cells });
  const runs = joinRuns([col(0, [[100, 200]]), col(10, []), col(20, []), col(30, [[100, 200]])], 15, 30);
  expect(runs.length).toBe(2);
});

test("bucketizeNear drops levels outside the range; mergeBuckets sums exchanges", () => {
  const lv = new Map([[0.01, 11379], [46_005, 2], [46_009, 1], [129_034_888, 1]]);
  const near = bucketizeNear(lv, 10, 30_000, 60_000);
  expect([...near]).toEqual([[46_000, 3]]);
  const sum = mergeBuckets(near, new Map([[46_000, 4], [46_010, 1]]));
  expect(sum.get(46_000)).toBe(7);
  expect(sum.get(46_010)).toBe(1);
});

test("autoMaxQty follows the biggest wall in view, never down to the minimum", () => {
  expect(autoMaxQty([250, 900, 400], 200)).toBe(900);
  expect(autoMaxQty([210], 200)).toBe(300);
  expect(autoMaxQty([], 200)).toBe(300);
});

test("walls are green up to BLUE_QTY and blue from there, like TapeSurf", () => {
  expect(wallColor(BLUE_QTY, 1)).toBe("rgb(10, 132, 255)");
  expect(wallColor(5000, 0)).toBe("rgb(10, 132, 255)");
  const dim = wallColor(200, 0);
  const bright = wallColor(900, 1);
  expect(dim).toBe("rgba(22, 46, 28, 1)");
  expect(bright).toBe("rgba(20, 190, 64, 1)");
});

test("a blue wall does not set the top of the green ramp", () => {
  expect(autoMaxQty([250, 2400, 400], 200)).toBe(400);
  expect(autoMaxQty([250, 600, 400], 200, 500)).toBe(400);
});

test("the blue threshold is the top of the range the user set", () => {
  expect(wallColor(740, 1, 1000)).toBe("rgba(20, 190, 64, 1)");
  expect(wallColor(1000, 1, 1000)).toBe("rgb(10, 132, 255)");
  expect(wallColor(600, 1, 500)).toBe("rgb(10, 132, 255)");
});

test("joinRuns: a column whose book did not reach the price does not end a wall there", () => {
  // A deep wall at 40000 seen by the browser, then a stretch of server
  // columns (a minute each) whose book only reached 45000..49000.
  const local = (t: number) => ({ t, x0: t, x1: t + 1, cells: [[40_000, 800]] as Array<[number, number]> });
  const server = (t: number) => ({ t, x0: t, x1: t + 1, cells: [] as Array<[number, number]>, span: 60_000, lo: 45_000, hi: 49_000 });
  const cols = [local(0), local(10_000)];
  for (let t = 60_000; t <= 600_000; t += 60_000) cols.push(server(t));
  cols.push(local(610_000));
  const runs = joinRuns(cols, 90_000, 300_000);
  expect(runs.length).toBe(1);
  expect(runs[0].x1).toBe(610_001);

  // The same columns reaching down to 40000 do see the wall gone.
  const reaching = cols.map((c) => ("lo" in c ? { ...c, lo: 39_000 } : c));
  expect(joinRuns(reaching, 90_000, 300_000).length).toBe(2);
});

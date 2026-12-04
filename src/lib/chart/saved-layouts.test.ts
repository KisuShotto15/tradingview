import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  captureLayoutState,
  drawingInLayout,
  intervalLabel,
  layoutDiffers,
  layoutSummary,
  makeOpenLayoutDirtyCheck,
  mergeSavedLayouts,
  MAIN_LAYOUT_ID,
  uniqueLayoutName,
  type SavedLayout,
} from "./saved-layouts";

const L = (id: string, updatedAt: number, extra: Partial<SavedLayout> = {}): SavedLayout => ({
  id,
  name: id,
  updatedAt,
  lastUsedAt: updatedAt,
  state: {},
  ...extra,
});

describe("saved layouts", () => {
  it("captures only layout fields, as a deep copy", () => {
    const src = { symbol: "BTCUSDT", config: { rsi: 6 }, watchlists: [1], chartColors: {} };
    const cap = captureLayoutState(src);
    expect(Object.keys(cap).sort()).toEqual(["config", "symbol"]);
    (src.config as { rsi: number }).rsi = 14;
    expect((cap.config as { rsi: number }).rsi).toBe(6);
  });

  it("detects drift in a layout field and ignores the rest", () => {
    const saved = captureLayoutState({ symbol: "BTCUSDT", timeframe: "5m" });
    expect(layoutDiffers(saved, { symbol: "BTCUSDT", timeframe: "5m", watchlists: [] })).toBe(false);
    expect(layoutDiffers(saved, { symbol: "BTCUSDT", timeframe: "1h" })).toBe(true);
  });

  it("memoised dirty check follows field identity", () => {
    const check = makeOpenLayoutDirtyCheck();
    const open = L("a", 1, { state: { symbol: "X" } });
    const st: { savedLayouts: SavedLayout[]; activeLayoutId: string; symbol: string } = {
      savedLayouts: [open],
      activeLayoutId: "a",
      symbol: "X",
    };
    expect(check(st)).toBe(false);
    const moved = { ...st, symbol: "Y" };
    expect(check(moved)).toBe(true);
  });

  it("puts legacy drawings in the main layout", () => {
    expect(drawingInLayout({}, MAIN_LAYOUT_ID)).toBe(true);
    expect(drawingInLayout({}, "swing")).toBe(false);
    expect(drawingInLayout({ layoutId: "swing" }, "swing")).toBe(true);
  });

  it("writes intervals the way TradingView does", () => {
    expect(intervalLabel("5m")).toBe("5");
    expect(intervalLabel("4h")).toBe("240");
    expect(intervalLabel("1d")).toBe("1D");
    expect(intervalLabel("1w")).toBe("1W");
    expect(intervalLabel("1M")).toBe("1M");
  });

  it("summarises the focused chart", () => {
    expect(layoutSummary({ symbol: "BTCUSDT.P", timeframe: "5m" })).toBe("BTCUSDT.P, 5");
    expect(
      layoutSummary({
        panes: [
          { id: "p1", symbol: "BTCUSDT", timeframe: "1h" },
          { id: "p2", symbol: "ETHUSDT", timeframe: "15m" },
        ],
        activePaneId: "p2",
      }),
    ).toBe("ETHUSDT, 15 +1");
  });

  it("picks a free name", () => {
    const list = [L("a", 1, { name: "Swing" }), L("b", 1, { name: "Swing (2)" })];
    expect(uniqueLayoutName("VWAP", list)).toBe("VWAP");
    expect(uniqueLayoutName("swing", list)).toBe("swing (3)");
  });

  it("merges by id, newer copy wins, tombstones stay deleted", () => {
    const local = [L("a", 5), L("b", 1), L("c", 1)];
    const cloud = [L("a", 3), L("b", 9, { name: "B2" }), L("d", 2), L("c", 7)];
    const out = mergeSavedLayouts(local, cloud, ["c"]);
    const byId = Object.fromEntries(out.map((l) => [l.id, l]));
    expect(Object.keys(byId).sort()).toEqual(["a", "b", "d"]);
    expect(byId.a.updatedAt).toBe(5);
    expect(byId.b.name).toBe("B2");
  });
});

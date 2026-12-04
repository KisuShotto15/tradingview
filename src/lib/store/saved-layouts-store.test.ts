import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { useChartStore } from "./chart-store";
import { MAIN_LAYOUT_ID } from "@/lib/chart/saved-layouts";

describe("chart-store saved layouts", () => {
  it("keeps each layout's studies, inputs and timeframe apart", () => {
    const s = () => useChartStore.getState();
    s().ensureLayouts();
    expect(s().activeLayoutId).toBe(MAIN_LAYOUT_ID);

    // Main: RSI 6 on 5m.
    s().setTimeframe("5m");
    s().setConfig({ rsi: 6 });
    s().saveLayout();

    // A new layout starts from the defaults, on the same chart.
    const swing = s().createLayout("Swing");
    expect(s().activeLayoutId).toBe(swing);
    expect(s().timeframe).toBe("5m");
    expect(s().config.rsi).toBe(14);

    s().setTimeframe("4h");
    if (!s().indicators.macd) s().toggleIndicator("macd");

    // Back to Main (autosave stores Swing on the way out).
    s().switchLayout(MAIN_LAYOUT_ID);
    expect(s().timeframe).toBe("5m");
    expect(s().config.rsi).toBe(6);
    expect(s().indicators.macd).toBe(false);

    s().switchLayout(swing);
    expect(s().timeframe).toBe("4h");
    expect(s().indicators.macd).toBe(true);
    expect(s().panes[0].timeframe).toBe("4h");
  });

  it("discards unsaved edits when asked not to save", () => {
    const s = () => useChartStore.getState();
    const id = s().activeLayoutId;
    s().setLayoutAutosave(false);
    s().setTimeframe("1d");
    s().switchLayout(MAIN_LAYOUT_ID, { saveCurrent: false });
    s().switchLayout(id, { saveCurrent: false });
    expect(s().timeframe).toBe("4h");
    s().setLayoutAutosave(true);
  });

  it("copies, renames, and refuses to delete the open layout", () => {
    const s = () => useChartStore.getState();
    const copy = s().copyLayout("Swing");
    const made = s().savedLayouts.find((l) => l.id === copy)!;
    expect(made.name).toBe("Swing (2)");
    s().renameLayout(copy, "Swing B");
    expect(s().savedLayouts.find((l) => l.id === copy)!.name).toBe("Swing B");
    const n = s().savedLayouts.length;
    s().deleteLayout(copy);
    expect(s().savedLayouts.length).toBe(n);
    s().switchLayout(MAIN_LAYOUT_ID);
    s().deleteLayout(copy);
    expect(s().savedLayouts.length).toBe(n - 1);
    expect(s().deletedLayoutIds.includes(copy)).toBe(true);
  });
});

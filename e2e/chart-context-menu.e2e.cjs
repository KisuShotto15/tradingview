// The chart's right-click menu carries TradingView's bulk actions: copy the
// price, remove every drawing on the symbol (after a confirm, since it cannot
// be undone) and remove every indicator (undoable).
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("right-click menu removes drawings and indicators", async () => {
  const app = await openApp({ state: { indicators: { rsi: true, volume: true } } });
  try {
    const { page } = app;
    await page.waitForTimeout(800);
    const plot = await mainPlot(page);
    const cx = plot.left + plot.width * 0.5;
    const cy = plot.top + plot.height * 0.5;

    // Two horizontal lines.
    for (const dy of [-60, 60]) {
      await page.keyboard.press("Alt+KeyH");
      await page.mouse.click(cx, cy + dy);
      await page.waitForTimeout(150);
    }
    await page.keyboard.press("Escape");
    const count = () => page.evaluate(() => document.querySelectorAll("[data-drawing-id]").length);
    assert.equal(await count(), 2, "two lines drawn");

    const menu = async () => {
      await page.mouse.click(cx + 120, cy, { button: "right" });
      await page.waitForTimeout(150);
    };

    await menu();
    assert.ok(await page.getByText("Copy price").isVisible());
    const rm = page.getByText("Remove drawings (2)");
    assert.ok(await rm.isVisible(), "lists the drawings to remove");

    // Declining the confirm keeps them.
    page.once("dialog", (d) => d.dismiss());
    await rm.dispatchEvent("mousedown");
    await page.waitForTimeout(200);
    assert.equal(await count(), 2, "dismissed: kept");

    await menu();
    page.once("dialog", (d) => d.accept());
    await page.getByText("Remove drawings (2)").dispatchEvent("mousedown");
    await page.waitForTimeout(300);
    assert.equal(await count(), 0, "accepted: removed");

    await menu();
    assert.ok(await page.getByText(/^Remove drawings$/).isVisible(), "no count when there is nothing to remove");
    await page.getByText("Remove indicators (2)").dispatchEvent("mousedown");
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.indicators);
    assert.equal(st.rsi, false);
    assert.equal(st.volume, false);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

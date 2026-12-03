// With the magnet off, Ctrl gives a magnet that lands on the candle however
// far above it the click is (the toolbar's strong magnet lets go there).
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("Ctrl snaps a horizontal line to the candle from well above it", async () => {
  const app = await openApp({ state: { magnetMode: false } });
  try {
    const { page } = app;
    await page.locator('[aria-label="Lines tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Horizontal line", { exact: true }).click();
    const plot = await mainPlot(page);
    const x = plot.x + plot.width * 0.5, y = plot.y + 6;
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await page.mouse.move(x + 1, y);
    await page.mouse.click(x + 1, y);
    await page.keyboard.up("Control");
    await page.waitForTimeout(400);
    const lineY = await page.evaluate(() => {
      const g = document.querySelector("[data-drawing-id]");
      const l = g && g.querySelector("line");
      return l ? Number(l.getAttribute("y1")) : null;
    });
    assert.notEqual(lineY, null, "a line was drawn");
    const clickY = y - plot.y;
    assert.ok(lineY - clickY > 5, `the line moved down onto the candle (click ${clickY}, line ${lineY})`);
  } finally {
    await app.close();
  }
});

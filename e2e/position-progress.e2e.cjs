// A long/short position drawn over bars that have already printed shows how
// the trade went, as TradingView's does: the stretch from the entry to the
// current price (or to the level that closed it) is shaded over the box, and
// a dashed line runs from the fill to that point.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("a long placed in the past shades the stretch covered and draws the trade's path", async () => {
  const app = await openApp({ state: { magnetMode: true, magnetStrength: "strong" } });
  try {
    const { page } = app;
    await page.waitForTimeout(800);
    const plot = await mainPlot(page);
    await page.locator('[aria-label="Positions tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Long position", { exact: true }).click();
    // Entry on a bar well inside the series (the magnet puts it on that bar's
    // OHLC, so the bar reaches it), target a little above.
    const x = plot.x + plot.width * 0.4;
    const y = plot.y + plot.height * 0.5;
    await page.mouse.click(x, y);
    await page.mouse.click(x + plot.width * 0.3, y - plot.height * 0.1);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const path = document.querySelector("[data-position-path]");
      const band = document.querySelector("[data-position-progress]");
      return {
        path: path ? path.getBoundingClientRect().toJSON() : null,
        band: band ? band.getBoundingClientRect().toJSON() : null,
      };
    });
    assert.ok(info.path, "the dashed path is drawn");
    assert.ok(info.band && info.band.height > 0, "the covered stretch is shaded");
    assert.ok(info.path.width > 5, `the path runs right from the fill (${info.path.width}px)`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

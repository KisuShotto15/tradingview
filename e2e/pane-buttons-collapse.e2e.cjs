// Hiding the sub-panes with a double-click keeps the main pane's A and L
// usable. The collapsed panes' own buttons used to stay, stacked at the main
// pane's bottom edge right on top of its A and L, which looked like they had
// disappeared with the studies.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("A and L stay on the price pane when the sub-panes are hidden", async () => {
  const app = await openApp({ state: { indicators: { volume: true, rsi: true, macd: true } } });
  try {
    const { page } = app;
    const groups = () => page.locator('button[aria-label="Auto scale"]').count();
    assert.equal(await groups(), 3, "one A per pane");
    const plot = await mainPlot(page);
    await page.mouse.dblclick(plot.x + plot.width * 0.5, plot.y + 30);
    await page.waitForTimeout(800);
    assert.equal(await groups(), 1, "only the price pane's A is left");
    // Nothing covers it, nor its L.
    for (const label of ["Auto scale", "Logarithmic scale"]) {
      const hit = await page.locator(`button[aria-label="${label}"]`).evaluate((b) => {
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      assert.ok(hit, `${label} is on top`);
    }
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

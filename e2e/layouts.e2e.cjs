// The two-chart layout splits the screen and each pane keeps its own symbol.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const panes = (page) =>
  page.evaluate(() => new Set([...document.querySelectorAll("canvas")]
    .map((c) => c.getBoundingClientRect()).filter((b) => b.width > 200 && b.height > 200)
    .map((b) => Math.round(b.x))).size);

test("two charts side by side", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    assert.equal(await panes(page), 1);
    await page.locator('[aria-label="Chart layout"]').click();
    await page.getByText("Two charts, side by side", { exact: true }).click();
    await page.waitForTimeout(4000);
    assert.equal(await panes(page), 2);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state);
    assert.equal(st.panes.length, 2);
  } finally {
    await app.close();
  }
});

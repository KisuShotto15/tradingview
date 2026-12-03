// A freehand brush stroke becomes one drawing.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("a brush stroke is saved as a drawing", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    await page.locator('[aria-label="Brushes tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Brush", { exact: true }).click();
    const plot = await mainPlot(page);
    const x = plot.x + plot.width * 0.3, y = plot.y + plot.height * 0.4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(x + i * 8, y + Math.sin(i / 3) * 30);
    await page.mouse.up();
    await page.waitForTimeout(500);
    const brushes = await page.evaluate(() => {
      const st = JSON.parse(localStorage.getItem("tv-gratis-drawings") || "null");
      const list = st?.state?.drawings ?? [];
      return list.filter((d) => d.kind === "brush").length;
    });
    const paths = await page.locator("[data-drawing-id]").count();
    assert.ok(brushes === 1 || paths === 1, `one brush drawing (store ${brushes}, svg ${paths})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

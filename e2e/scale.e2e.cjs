// A price scale set by hand survives a symbol switch, and the new symbol is
// still fitted to the screen once. The A and L buttons stay readable under
// the cursor.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, autoScaleStates, mainPlot } = require("./lib.cjs");

/** Bright pixels in the top 60% of the main pane: candles, not grid or volume. */
const inkAbove = (page) =>
  page.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const d = c.getContext("2d").getImageData(0, 0, c.width, Math.floor(c.height * 0.6)).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 300) n++;
    return n;
  });

test("manual scale stays manual across a symbol switch, and the chart is fitted", async () => {
  const app = await openApp({ price: (s) => (s.startsWith("ETH") ? 60 : 60000) });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    const ax = plot.x + plot.width + 30, ay = plot.y + 150;
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move(ax, ay + 120, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    assert.equal((await autoScaleStates(page))[0], "off", "dragging the axis turns auto scale off");

    await page.click("text=ETHUSDT");
    await page.waitForTimeout(3000);
    assert.equal((await autoScaleStates(page))[0], "off", "the A keeps the user's choice");
    assert.ok((await inkAbove(page)) > 500, "the new symbol's candles are on screen");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the crosshair does not cover the A and L buttons", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    const a = await page.locator('button[aria-label="Auto scale"]').first().boundingBox();
    await page.mouse.move(a.x - 40, a.y + 5);
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 5 });
    await page.waitForTimeout(300);
    const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), [a.x + a.width / 2, a.y + a.height / 2]);
    assert.equal(top, "Auto scale");
  } finally {
    await app.close();
  }
});

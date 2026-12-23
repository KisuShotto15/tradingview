// Replay a day, set up a long by dragging, and place it.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

test("a backtest long is set up by dragging its levels", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    await page.click('button[aria-label="Bar replay"]');
    await page.waitForTimeout(600);
    await page.click("text=pick a day");
    await page.waitForTimeout(2500);
    // The replay toolbar sits under the chart, not over its time axis.
    const overlap = await page.evaluate(() => {
      const bar = document.querySelector('[aria-label="Step forward"]').getBoundingClientRect();
      const lowest = Math.max(...[...document.querySelectorAll("canvas")].map((c) => c.getBoundingClientRect().bottom));
      return bar.top < lowest;
    });
    assert.equal(overlap, false, "the toolbar does not cover the chart");
    await page.click('button:has-text("Long")');
    await page.waitForTimeout(500);
    assert.equal(await page.locator("[data-bt-level]").count(), 3, "entry, stop and target");

    const text = (lv) => page.$eval(`[data-bt-level="${lv}"]`, (e) => e.innerText);
    const drag = async (lv, dy) => {
      const bb = await page.locator(`[data-bt-level="${lv}"]`).boundingBox();
      const x = bb.x + 10, y = bb.y + bb.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + (dy * i) / 6);
      await page.mouse.up();
      await page.waitForTimeout(200);
    };
    const slBefore = await text("sl");
    await drag("sl", 60);
    assert.notEqual(await text("sl"), slBefore, "the stop moved");

    await drag("entry", 30);
    assert.match(await text("entry"), /limit/i, "an entry below the close on a long is a limit");
    await page.click('[data-bt-level="entry"] button[aria-label="Place order"]');
    await page.waitForTimeout(300);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

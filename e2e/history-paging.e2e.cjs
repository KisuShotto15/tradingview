// Panning left loads older history a page at a time, without moving the view.
// The chart used to load 1000 bars once and stop there: a daily chart ended
// about three years back with empty space to its left.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("panning to the first bar pages older history and keeps the view", async () => {
  const pages = [];
  const app = await openApp({
    state: { timeframe: "1d", panes: [{ id: "p1", symbol: "BTCUSDT", timeframe: "1d" }] },
    routes: async (page, { klines, JSON_HEADERS }) => {
      // Slow, so the view can be read before and after a page lands.
      await page.route(/api\.binance\.com\/api\/v3\/klines.*endTime/, async (r) => {
        pages.push(Number(new URL(r.request().url()).searchParams.get("endTime")));
        await new Promise((res) => setTimeout(res, 1500));
        r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(klines(r.request().url())) });
      });
    },
  });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    const legend = () =>
      page.evaluate(() => (document.body.innerText.match(/O\s*[\d,.]+\s*H\s*[\d,.]+\s*L\s*[\d,.]+\s*C\s*[\d,.]+/) || [null])[0]);
    const panLeftUntil = async (n) => {
      for (let i = 0; i < 40 && pages.length < n; i++) {
        await page.mouse.move(plot.x + plot.width * 0.1, plot.y + 150);
        await page.mouse.down();
        await page.mouse.move(plot.x + plot.width * 0.9, plot.y + 150, { steps: 8 });
        await page.mouse.up();
        await page.waitForTimeout(100);
      }
    };

    await panLeftUntil(1);
    assert.equal(pages.length, 1, "one page asked for at the left edge");

    // The bar under a fixed x before the page lands is the bar there after.
    const x = plot.x + plot.width * 0.5;
    await page.mouse.move(x, plot.y + 200);
    await page.waitForTimeout(100);
    const before = await legend();
    await page.waitForTimeout(2500);
    await page.mouse.move(x, plot.y + 210);
    await page.mouse.move(x, plot.y + 200);
    await page.waitForTimeout(100);
    assert.ok(before, "the legend reads a bar");
    assert.equal(await legend(), before, "the view did not move when the page was prepended");

    // Further left, the next page starts where the last one ended.
    await panLeftUntil(2);
    assert.equal(pages.length, 2, "a second page");
    assert.ok(pages[1] < pages[0], `the second page is older (${pages[1]} < ${pages[0]})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

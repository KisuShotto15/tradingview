// An unselected fib retracement only answers on its level lines. The empty
// space between them belongs to the chart, as in TradingView: dragging there
// pans the chart, and does not select or grab the fib. A large fib on a weekly
// chart used to cover most of the pane and swallow every click.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("dragging inside a fib, selected or not, pans the chart; its lines still select it", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    await page.waitForTimeout(800);
    const plot = await mainPlot(page);
    const x0 = plot.left + plot.width * 0.25;
    const x1 = plot.left + plot.width * 0.7;
    const yTop = plot.top + plot.height * 0.15;
    const yBot = plot.top + plot.height * 0.85;

    await page.keyboard.press("Alt+KeyF");
    await page.mouse.click(x0, yBot);
    await page.mouse.click(x1, yTop);
    await page.waitForTimeout(200);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);

    const g = page.locator("[data-drawing-id]").first();
    assert.equal(await g.getAttribute("data-selected"), "false", "starts unselected");
    const before = await g.boundingBox();

    // Somewhere between two levels (0.382 and 0.5 are 12% apart: aim mid-way).
    const mx = (x0 + x1) / 2;
    const my = yTop + (yBot - yTop) * 0.56;
    await page.mouse.move(mx, my);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(mx - 12 * i, my, { steps: 1 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    assert.equal(await g.getAttribute("data-selected"), "false", "the drag did not select the fib");
    const after = await g.boundingBox();
    assert.ok(before.x - after.x > 60, `the chart panned under the fib (${before.x} → ${after.x})`);

    // A click on a level line (the 0, at the second point) selects it.
    const top = after.y + 1;
    const lineY = await page.evaluate(() => {
      const ls = [...document.querySelectorAll("[data-drawing-id] line.chart-hit-line")];
      return ls.map((l) => l.getBoundingClientRect().top);
    });
    assert.ok(lineY.length > 3, "level lines are hit targets");
    await page.mouse.click(after.x + after.width / 2, Math.min(...lineY));
    await page.waitForTimeout(200);
    assert.equal(await g.getAttribute("data-selected"), "true", "a level line selects it");
    void top;

    // Selected, the empty space is still the chart's: a drag there pans and
    // deselects instead of being held by the fib (it used to keep every click
    // inside its box, so the chart could not be moved until Escape).
    const sel = await g.boundingBox();
    await page.mouse.move(mx, my);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(mx - 12 * i, my, { steps: 1 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const panned = await g.boundingBox();
    assert.ok(sel.x - panned.x > 60, `a selected fib does not block panning (${sel.x} → ${panned.x})`);
    // The pan rescales the pane (auto scale), which moves the levels, so the
    // empty spot is measured again: midway between the two widest-apart
    // neighbouring level lines.
    const gap = await page.evaluate(() => {
      const ys = [...document.querySelectorAll("[data-drawing-id] line.chart-hit-line")]
        .map((l) => { const r = l.getBoundingClientRect(); return r.top + r.height / 2; })
        .sort((a, b) => a - b);
      let best = null;
      for (let i = 1; i < ys.length; i++) if (!best || ys[i] - ys[i - 1] > best.h) best = { y: (ys[i] + ys[i - 1]) / 2, h: ys[i] - ys[i - 1] };
      return best;
    });
    assert.ok(gap && gap.h > 20, `room between two levels: ${JSON.stringify(gap)}`);
    await page.mouse.click(panned.x + panned.width / 2, gap.y);
    await page.waitForTimeout(200);
    assert.equal(await g.getAttribute("data-selected"), "false", "a click in its empty space deselects it");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

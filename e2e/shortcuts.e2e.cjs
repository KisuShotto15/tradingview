// TradingView's Alt + letter shortcuts: Alt+F arms the fib retracement, Alt+H
// the horizontal line, Alt+L toggles the log scale. Matched on the physical
// key, so they work where Option+F types "ƒ".
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("Alt + letter arms drawing tools and toggles the scale", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    await page.mouse.move(plot.x + plot.width * 0.5, plot.y + plot.height * 0.5);

    await page.keyboard.press("Alt+KeyF");
    await page.mouse.click(plot.x + plot.width * 0.3, plot.y + plot.height * 0.3);
    await page.mouse.click(plot.x + plot.width * 0.6, plot.y + plot.height * 0.7);
    await page.waitForTimeout(300);
    const fib = await page.locator("text[data-fib-level]").count();
    assert.ok(fib > 0, "Alt+F drew a fib retracement");

    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Alt+KeyH");
    await page.mouse.click(plot.x + plot.width * 0.5, plot.y + plot.height * 0.5);
    await page.waitForTimeout(300);
    assert.equal(await page.locator("[data-drawing-id]").count(), 2, "Alt+H drew a horizontal line");

    const log = page.locator('[aria-label="Logarithmic scale"]').first();
    assert.equal(await log.getAttribute("aria-pressed"), "false");
    await page.keyboard.press("Alt+KeyL");
    await page.waitForTimeout(200);
    assert.equal(await log.getAttribute("aria-pressed"), "true", "Alt+L turned the log scale on");
    await page.keyboard.press("Alt+KeyL");
    await page.waitForTimeout(200);
    assert.equal(await log.getAttribute("aria-pressed"), "false");

    // The symbol search must not open on an Alt shortcut.
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

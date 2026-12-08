// Dragging a long's stop on a phone with the strong magnet on: the stop must
// follow the finger past the candle under it (the handle only moves
// vertically, so `hold` pinned it to that one bar's OHLC), and therefore sit
// where the crosshair's dashed line and axis label are.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("a long's stop dragged below the candle follows the finger with the magnet on", async () => {
  const app = await openApp({ mobile: true, state: { magnetMode: true, magnetStrength: "strong" } });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    await page.locator('[aria-label="Drawing tools"]').click();
    await page.getByRole("dialog", { name: "Drawings" }).getByText("Long position", { exact: true }).first().click();
    await page.waitForTimeout(600);
    const cdp = await page.context().newCDPSession(page);
    const t = (type, x, y) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
    // Place: tap at the cursor, steer it up and right, tap again.
    const fx = plot.x + plot.width * 0.3, fy = plot.y + plot.height * 0.3;
    await t("touchStart", fx, fy); await t("touchEnd"); await page.waitForTimeout(400);
    await t("touchStart", fx, fy);
    for (let i = 1; i <= 10; i++) await t("touchMove", fx + i * 6, fy - i * 4);
    await t("touchEnd"); await page.waitForTimeout(300);
    await t("touchStart", fx, fy); await t("touchEnd"); await page.waitForTimeout(600);

    const handles = () => page.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter((e) => e.style && e.style.cursor === "ns-resize")
        .map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })
        .sort((a, b) => b[1] - a[1]));
    const [[sx, sy]] = await handles();
    // Select the box with a tap, then drag the stop 48px down.
    await t("touchStart", sx + 40, sy - 20); await t("touchEnd"); await page.waitForTimeout(500);
    await t("touchStart", sx, sy);
    for (let i = 1; i <= 12; i++) { await t("touchMove", sx + i * 0.3, sy + i * 4); await page.waitForTimeout(16); }
    await page.waitForTimeout(200);
    const [[, during]] = await handles();
    await t("touchEnd");
    assert.ok(Math.abs(during - (sy + 48)) < 4, `the stop follows the finger (${during.toFixed(1)} vs ${(sy + 48).toFixed(1)})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

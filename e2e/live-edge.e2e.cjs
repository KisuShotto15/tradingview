// The view stays on the newest bars when the timeframe changes, and "back to
// now" reaches them on the first click. Both were reported: switching
// timeframe reopened it wherever it had last been left (hours back), and the
// button stopped a few percent short of the live edge, so from far back it
// stayed on screen and took a second click.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const BACK = 'button[aria-label="Scroll to the most recent bar"]';

test("switching timeframe from the live edge stays on the live edge", async () => {
  const app = await openApp({
    routes: async (page) => {
      // 15m last left far in the past.
      await page.addInitScript(() => {
        if (sessionStorage.getItem("e2e-viewport")) return;
        sessionStorage.setItem("e2e-viewport", "1");
        const now = Math.floor(Date.now() / 1000);
        const from = Math.floor((now - 600 * 900) / 900) * 900;
        localStorage.setItem(
          "kc-viewport-v1",
          JSON.stringify({ "BTCUSDT|15m": { span: 80, fromTime: from, rightOffset: -520, at: Date.now() } }),
        );
      });
    },
  });
  try {
    const { page } = app;
    assert.equal(await page.locator(BACK).count(), 0, "5m opens on the live edge");
    await page.getByRole("button", { name: "15m", exact: true }).first().click();
    await page.waitForTimeout(3000);
    assert.equal(await page.locator(BACK).count(), 0, "15m opens on the live edge too");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("back to now reaches the live edge on the first click", async () => {
  const app = await openApp({});
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    // Zoom out, then pan a long way back.
    await page.mouse.move(plot.x + plot.width * 0.5, plot.y + 150);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(50);
    }
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(plot.x + plot.width * 0.05, plot.y + 150);
      await page.mouse.down();
      await page.mouse.move(plot.x + plot.width * 0.95, plot.y + 150, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(800);
    assert.equal(await page.locator(BACK).count(), 1, "the button shows once scrolled back");
    await page.locator(BACK).click();
    await page.waitForTimeout(1200);
    assert.equal(await page.locator(BACK).count(), 0, "one click is enough");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

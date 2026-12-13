// A standalone price alert's line on the chart is dragged to a new price,
// instead of deleting the alert and creating it again.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const KEY = "tv-gratis-alerts";

test("dragging an alert line moves the alert to the new price", async () => {
  const app = await openApp({
    price: () => 60000,
    routes: async (page) => {
      await page.addInitScript((key) => {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key, JSON.stringify({
          version: 2,
          state: {
            deletedAlertIds: {},
            alerts: [{ id: "e2e-drag", symbol: "BTCUSDT", condition: "crossing", value: 60000, trigger: "once", expiresAt: null,
              message: "", sound: false, toast: true, enabled: true, createdAt: 1, updatedAt: 1 }],
          },
        }));
      }, KEY);
    },
  });
  try {
    const { page } = app;
    const grab = page.locator('[data-testid="alert-grab"][data-alert-id="e2e-drag"]');
    await grab.waitFor({ state: "visible", timeout: 15000 });
    const box = await grab.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, y - i * 10);
    await page.mouse.up();
    await page.waitForTimeout(300);

    const alert = await page.evaluate((key) =>
      JSON.parse(localStorage.getItem(key)).state.alerts.find((a) => a.id === "e2e-drag"), KEY);
    assert.ok(alert, "the alert still exists");
    assert.ok(alert.value > 60000, `dragged up, so the price rose: ${alert.value}`);
    assert.ok(alert.updatedAt > 1, "the change is stamped for sync");

    // The strip followed the line to its new place.
    const after = await grab.boundingBox();
    assert.ok(Math.abs(after.y + after.height / 2 - (y - 80)) < 6, `strip at ${after.y}, expected near ${y - 80}`);
  } finally {
    await app.close();
  }
});

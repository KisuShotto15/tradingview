// Switching symbol must not fire the new symbol's alerts against the old
// symbol's last price.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

test("no false alert when switching to a symbol with a far lower price", async () => {
  const app = await openApp({
    price: (s) => (s.startsWith("ETH") ? 60 : 60000),
    routes: async (page) => {
      await page.addInitScript(() => {
        localStorage.setItem("tv-gratis-alerts", JSON.stringify({
          version: 2,
          state: {
            deletedAlertIds: {},
            alerts: [{ id: "e2e-eth", symbol: "ETHUSDT", condition: "crossing", value: 1000, trigger: "once", expiresAt: null,
              message: "E2E ETH alert", sound: false, toast: true, enabled: true, createdAt: 1, updatedAt: 1 }],
          },
        }));
      });
    },
  });
  try {
    const { page } = app;
    await page.click("text=ETHUSDT");
    await page.waitForTimeout(3000);
    // A one-shot alert switches itself off when it fires. (Its text is also
    // in the alerts panel, so looking for the toast's text proves nothing.)
    const alert = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-alerts")).state.alerts.find((a) => a.id === "e2e-eth"));
    assert.equal(alert.enabled, true, "the alert did not fire");
    assert.equal(alert.lastTriggeredAt, undefined);
  } finally {
    await app.close();
  }
});

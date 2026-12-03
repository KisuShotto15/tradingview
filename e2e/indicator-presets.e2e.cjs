// A study can keep named profiles: save the RSI at 6, go back to the stock 14
// and forth again, and the pill follows. Resetting it leaves the MACD alone.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const pillText = (page, prefix) =>
  page.evaluate((p) => [...document.querySelectorAll("span.font-medium")].map((s) => s.textContent).find((t) => t && t.startsWith(p)) ?? null, prefix);

test("indicator profiles: save, switch back to default and back again", async () => {
  const app = await openApp({ state: { indicators: { rsi: true, macd: true, volume: true }, config: { macdFast: 8 } } });
  try {
    const { page } = app;
    // The RSI pill is the one whose label starts with "RSI".
    const pill = page.locator("span.font-medium", { hasText: /^RSI \d+$/ }).locator("xpath=..");
    await pill.hover();
    await pill.locator('[aria-label="Settings"]').click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Profiles").waitFor();

    const period = dlg.locator("label", { hasText: "Period" }).locator("input");
    await period.fill("6");
    await dlg.getByText("Save current as…").click();
    await dlg.getByLabel("Profile name").fill("RSI 6");
    await dlg.getByRole("button", { name: "Save", exact: true }).click();
    await dlg.getByRole("button", { name: "Apply" }).click();
    await page.waitForTimeout(500);
    assert.equal(await pillText(page, "RSI "), "RSI 6", "applied");

    await pill.hover();
    await pill.locator('[aria-label="Settings"]').click();
    await dlg.getByRole("button", { name: /^Default/ }).click();
    await page.waitForTimeout(400);
    assert.equal(await pillText(page, "RSI "), "RSI 14", "default picked applies at once");
    await dlg.getByRole("button", { name: /^RSI 6/ }).click();
    await page.waitForTimeout(400);
    assert.equal(await pillText(page, "RSI "), "RSI 6", "the saved profile applies at once");
    await dlg.getByRole("button", { name: "Reset defaults" }).click();
    await page.waitForTimeout(400);
    assert.equal(await pillText(page, "RSI "), "RSI 14");
    assert.equal(await pillText(page, "MACD "), "MACD 8, 26, 9", "reset left the MACD alone");

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.indicatorPresets);
    assert.equal(stored.rsi[0].name, "RSI 6");
    assert.equal(stored.rsi[0].values.rsi, 6);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

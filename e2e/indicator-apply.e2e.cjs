// Apply closes the settings dialog of every study. It used to do nothing at
// all for the ones whose settings apply live (OBV, VWAP, VRVP,
// key levels), since save() had no branch for them; tall ones also ran
// past the viewport, so Apply could not be reached.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

test("Apply closes the settings dialog for every study", async () => {
  const indicators = { rsi: true, macd: true, volume: true, obv: true, vwap: true, vrvp: true, keylevels: true, adx: true };
  const app = await openApp({ state: { indicators } });
  try {
    const { page } = app;
    const gears = page.locator('[aria-label="Settings"]');
    await gears.first().waitFor();
    const n = await gears.count();
    assert.ok(n >= Object.keys(indicators).length - 1, `found ${n} settings buttons`);
    const stuck = [];
    for (let i = 0; i < n; i++) {
      const gear = gears.nth(i);
      await gear.locator("xpath=..").hover();
      await gear.click({ force: true });
      const dlg = page.getByRole("dialog");
      await dlg.waitFor();
      const title = await dlg.locator("h2").textContent();
      const apply = dlg.getByRole("button", { name: "Apply" });
      if (!(await apply.count())) { stuck.push(`${title} (no Apply)`); await page.keyboard.press("Escape"); await page.waitForTimeout(300); continue; }
      await apply.click();
      await page.waitForTimeout(300);
      if (await dlg.count()) {
        stuck.push(title);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
    }
    assert.deepEqual(stuck, [], "dialogs left open after Apply");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

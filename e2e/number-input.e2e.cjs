// An indicator's number field can be emptied and retyped.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

test("an indicator period can be cleared and retyped", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    const pill = page.locator("text=EMA 20").first();
    await pill.hover();
    await pill.locator("xpath=ancestor::div[1]").locator("button").nth(1).click();
    await page.waitForTimeout(500);
    const input = page.locator('input[type="number"]').first();
    await input.click();
    await input.press("End");
    await input.press("Backspace");
    await input.press("Backspace");
    assert.equal(await input.inputValue(), "", "the field empties");
    await input.type("12");
    assert.equal(await input.inputValue(), "12");
    await input.press("Backspace");
    await input.press("Backspace");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(100);
    assert.equal(await input.inputValue(), "12", "blurring an empty field restores the last value");
  } finally {
    await app.close();
  }
});

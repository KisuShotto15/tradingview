// A day session loads bars up to that date's UTC close, not 17:00 New York,
// so a trade still open at the cash close can play out.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

test("a day session runs to the UTC close", async () => {
  const ends = [];
  const app = await openApp({
    routes: async (page) => {
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (/klines/.test(u.pathname) && u.searchParams.get("endTime")) ends.push(Number(u.searchParams.get("endTime")));
      });
    },
  });
  try {
    const { page } = app;
    await page.click('button[aria-label="Bar replay"]');
    await page.waitForTimeout(600);
    await page.click("text=pick a day");
    await page.waitForTimeout(2500);
    const date = await page.locator('input[type="date"]').inputValue();
    const [y, m, d] = date.split("-").map(Number);
    assert.ok(ends.length > 0, "the session fetched history");
    assert.equal(ends[ends.length - 1], Date.UTC(y, m - 1, d + 1) - 1, "ending at 00:00 UTC of the next day");
  } finally {
    await app.close();
  }
});

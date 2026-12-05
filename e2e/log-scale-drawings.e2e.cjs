// A fib on a log chart spaces its levels in log price, as TradingView's does:
// they used to be linear in price, so on a 15k → 126k move the 0.75 level sat
// near the middle of the drawing once placed, though the preview that placed
// it showed it three quarters of the way down. On either scale the levels are
// evenly spaced on screen; the prices they read differ.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot, JSON_HEADERS } = require("./lib.cjs");

/** A series rising tenfold, so log and linear coordinates differ a lot. */
function rising(url) {
  const u = new URL(url);
  const tf = 300;
  const limit = Math.min(Number(u.searchParams.get("limit") || 500), 1000);
  const last = Math.floor(Date.now() / 1000 / tf) * tf;
  const out = [];
  for (let i = limit - 1; i >= 0; i--) {
    const b = 10 * Math.pow(10, (limit - 1 - i) / (limit - 1));
    out.push([(last - i * tf) * 1000, String(b), String(b * 1.002), String(b * 0.998), String(b), "10"]);
  }
  return out;
}

const levels = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("text[data-fib-level]")].map((t) => [
        t.getAttribute("data-fib-level"),
        { y: Number(t.previousElementSibling.getAttribute("y1")), price: Number(t.textContent.split(/\s+/)[1].replace(/,/g, "")) },
      ]),
    ),
  );

/** 0.5 is halfway on screen, and its price is `mean` of the two ends'. */
function check(lv, mean, name) {
  const mid = (lv["0"].y + lv["1"].y) / 2;
  assert.ok(Math.abs(lv["0.5"].y - mid) < 1.5, `${name}: 0.5 halfway on screen (${lv["0.5"].y} vs ${mid})`);
  const want = mean(lv["0"].price, lv["1"].price);
  assert.ok(Math.abs(lv["0.5"].price - want) / want < 0.01, `${name}: 0.5 reads ${lv["0.5"].price}, want ${want}`);
}

test("a fib's levels are spaced in log price on a log chart", async () => {
  const app = await openApp({
    routes: async (page) => {
      await page.route(/api\.binance\.com\/api\/v3\/klines/, (r) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(rising(r.request().url())) }));
    },
  });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    await page.locator('[aria-label="Fibonacci tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Fib retracement", { exact: true }).click();
    const x1 = plot.x + plot.width * 0.3, x2 = plot.x + plot.width * 0.6;
    await page.mouse.click(x1, plot.y + plot.height * 0.15);
    await page.mouse.click(x2, plot.y + plot.height * 0.85);
    await page.mouse.click(plot.x + 10, plot.y + 10);
    await page.waitForTimeout(400);
    const arith = (a, b) => (a + b) / 2;
    const geo = (a, b) => Math.sqrt(a * b);
    check(await levels(page), arith, "linear");

    await page.locator('[aria-label="Logarithmic scale"]').first().click();
    await page.waitForTimeout(600);
    check(await levels(page), geo, "log");

    await page.locator('[aria-label="Logarithmic scale"]').first().click();
    await page.waitForTimeout(600);
    check(await levels(page), arith, "linear again");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

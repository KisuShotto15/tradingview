// Opening another backtest trade with the pointer over a sub-pane: the library
// hit-tests the crosshair while the new day's bars go in, and a histogram still
// holding the old day's (MACD, Squeeze) threw there ("Value is null"), which cut
// the update short and left every pane black.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { openApp, klines, mainPlot, JSON_HEADERS } = require("./lib.cjs");

const report = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/backtest/vwap-reversion.json"), "utf8"));
const trades = report.variants[0].trades;
const GRAN = { "1m": "1m", "5m": "5m", "15m": "15m", "1H": "1h", "4H": "4h", "1Dutc": "1d", "1Wutc": "1w" };

async function bitget(page) {
  const json = (r, data) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ code: "00000", data }) });
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/contracts/, (r) =>
    json(r, [{ symbol: "BTCUSDT", baseCoin: "BTC", quoteCoin: "USDT", symbolType: "perpetual", symbolStatus: "normal" }]),
  );
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/(history-)?candles/, (r) => {
    const u = new URL(r.request().url());
    const b = new URL("https://x/klines");
    b.searchParams.set("interval", GRAN[u.searchParams.get("granularity")] || "5m");
    b.searchParams.set("limit", u.searchParams.get("limit") || "100");
    if (u.searchParams.get("endTime")) b.searchParams.set("endTime", u.searchParams.get("endTime"));
    json(r, klines(b.toString(), () => trades.at(-1).entry).map((x) => [String(x[0]), x[1], x[2], x[3], x[4], x[5], "0"]));
  });
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/tickers/, (r) => json(r, []));
  await page.routeWebSocket(/ws\.bitget\.com/, () => {});
}

/** Share of the main pane's pixels that are candle-coloured (not background or grid). */
function painted(page) {
  return page.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 110) n++;
    return n;
  });
}

test("changing trade with the pointer over a sub-pane keeps the chart painted", async () => {
  const app = await openApp({
    routes: bitget,
    state: { indicators: { volume: true, macd: true, squeeze: true } },
    path: `/?bt=${trades.at(-1).id}&v=current`,
  });
  try {
    const { page } = app;
    await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 20000 });
    await page.waitForTimeout(3000);
    const box = await mainPlot(page);
    const paneBelow = box.y + box.height + 60;
    const counts = [];
    // Far apart, so one day's bars never overlap the next one's, and going
    // both ways in time. The list may be sorted either way.
    const n = await page.locator("li button").count();
    const picks = [n - 2, 1, Math.floor(n / 2), n - 5, 4, Math.floor(n / 3), Math.floor((2 * n) / 3), 2];
    for (const [i, k] of picks.entries()) {
      await page.mouse.move(box.x + box.width * (0.25 + 0.07 * i), paneBelow);
      await page.locator("li button").nth(k).evaluate((el) => el.click());
      await page.waitForTimeout(1500);
      counts.push(await painted(page));
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/pick-${i}.png` });
    }
    assert.deepEqual(app.errors, []);
    assert.ok(counts.every((n) => n > 500), `every trade is painted: ${counts}`);
  } finally {
    await app.close();
  }
});

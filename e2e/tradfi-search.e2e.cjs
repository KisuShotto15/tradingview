// Binance's TradFi perps (stocks, index ETFs, metals) carry contractType
// TRADIFI_PERPETUAL, which the symbol list used to filter out. Searching
// "US500" must find the S&P 500 perp (SPYUSDT.P) and chart it from the
// futures klines.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, JSON_HEADERS } = require("./lib.cjs");

const FAPI = {
  symbols: [
    { symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING", contractType: "PERPETUAL" },
    { symbol: "SPYUSDT", baseAsset: "SPY", quoteAsset: "USDT", status: "TRADING", contractType: "TRADIFI_PERPETUAL" },
    { symbol: "XAUUSDT", baseAsset: "XAU", quoteAsset: "USDT", status: "TRADING", contractType: "TRADIFI_PERPETUAL" },
  ],
};
const SPOT = { symbols: [{ symbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT", status: "TRADING" }] };

test("TradFi perps: US500 finds SPYUSDT.P and charts it", async () => {
  const klineUrls = [];
  const app = await openApp({
    routes: async (page) => {
      await page.route(/fapi\.binance\.com\/fapi\/v1\/exchangeInfo/, (r) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(FAPI) }));
      await page.route(/api\.binance\.com\/api\/v3\/exchangeInfo/, (r) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(SPOT) }));
      page.on("request", (req) => { if (/fapi\/v1\/klines/.test(req.url())) klineUrls.push(req.url()); });
    },
  });
  try {
    const { page } = app;
    await page.mouse.click(400, 300);
    await page.keyboard.type("US500");
    const input = page.getByPlaceholder(/BTC, ETH/);
    await input.waitFor();
    assert.equal(await input.inputValue(), "US500");
    const row = page.locator("button", { hasText: "S&P 500" }).first();
    await row.waitFor({ timeout: 5000 });
    assert.match(await row.innerText(), /SPY/);
    assert.equal(await page.locator("button", { hasText: "Bitcoin" }).count(), 0, "BTC is not a match");
    await row.click();
    await page.waitForTimeout(1500);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.symbol);
    assert.equal(stored, "SPYUSDT.P");
    assert.ok(klineUrls.some((u) => /symbol=SPYUSDT/.test(u)), "charted from the futures klines");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

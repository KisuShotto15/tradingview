// The watchlist's daily % restarts at 00:00 UTC without a reload.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const START = Date.UTC(2026, 11, 2, 23, 59, 0);
const DAY2 = Date.UTC(2026, 11, 3) / 1000;

test("daily % re-bases on the new UTC day", async () => {
  let nowSec = START / 1000;
  const app = await openApp({
    clock: START,
    now: () => nowSec * 1000,
    routes: async (page, { JSON_HEADERS }) => {
      await page.route(/api\.binance\.com\/api\/v3\/klines.*interval=1d/, (r) => {
        const day = Math.floor(nowSec / 86400) * 86400;
        const open = day >= DAY2 ? 110 : 100;
        r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify([[day * 1000, String(open), "112", "99", "111", "1"]]) });
      });
      await page.route(/api\.binance\.com\/api\/v3\/ticker\/24hr/, (r) =>
        r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify([{ symbol: "BTCUSDT", lastPrice: "111", priceChangePercent: "5.00", quoteVolume: "1" }]) }),
      );
    },
    price: () => 111,
  });
  try {
    const { page } = app;
    const row = () =>
      page.evaluate(() => {
        const t = document.body.innerText;
        const i = t.indexOf("BTCUSDT", t.indexOf("PRICE"));
        return t.slice(i, i + 40).replace(/\s+/g, " ");
      });
    assert.match(await row(), /11\.00%/, "measured from yesterday's open of 100");
    nowSec = DAY2 + 5;
    await page.clock.runFor(75_000);
    assert.match(await row(), /0\.91%/, "measured from today's open of 110");
  } finally {
    await app.close();
  }
});

// Bitget's USDT-M perps are a data source of their own: searching finds a
// `BITGET:` row, picking it charts Bitget's klines, its socket moves the live
// price, and a watchlist row is priced from Bitget's tickers.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, klines, JSON_HEADERS } = require("./lib.cjs");

const GRAN = { "1m": "1m", "5m": "5m", "15m": "15m", "1H": "1h", "4H": "4h", "1Dutc": "1d", "1Wutc": "1w" };
const LEVEL = 1.2345;

/** Bitget's kline endpoints answered from the shared generator. */
function bitgetCandles(url) {
  const u = new URL(url);
  const b = new URL("https://x/klines");
  b.searchParams.set("interval", GRAN[u.searchParams.get("granularity")] || "5m");
  b.searchParams.set("limit", u.searchParams.get("limit") || "100");
  if (u.searchParams.get("endTime")) b.searchParams.set("endTime", u.searchParams.get("endTime"));
  const rows = klines(b.toString(), () => LEVEL).map((r) => [String(r[0]), r[1], r[2], r[3], r[4], r[5], "0"]);
  return { code: "00000", msg: "success", data: rows };
}

const ok = (data) => ({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ code: "00000", msg: "success", data }) });

test("Bitget perps: search, chart, live trades and watchlist", async () => {
  const candleUrls = [];
  const subscribed = new Set();
  let socket = null;
  const app = await openApp({
    state: {
      watchlists: [{ id: "w1", name: "Default", items: [{ id: "i1", type: "symbol", value: "BITGET:XYZUSDT.P" }] }],
      activeWatchlistId: "w1",
    },
    routes: async (page) => {
      await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/contracts/, (r) =>
        r.fulfill(ok([
          { symbol: "BTCUSDT", baseCoin: "BTC", quoteCoin: "USDT", symbolType: "perpetual", symbolStatus: "normal" },
          { symbol: "XYZUSDT", baseCoin: "XYZ", quoteCoin: "USDT", symbolType: "perpetual", symbolStatus: "normal" },
        ])),
      );
      await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/(history-)?candles/, (r) => {
        candleUrls.push(r.request().url());
        r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(bitgetCandles(r.request().url())) });
      });
      await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/tickers/, (r) =>
        r.fulfill(ok([{ symbol: "XYZUSDT", lastPr: "1.2345", change24h: "0.05", open24h: "1.17", high24h: "1.3", low24h: "1.1", baseVolume: "1", quoteVolume: "1" }])),
      );
      await page.route(/\/api\/trade\/exchange-info/, (r) => r.fulfill({ status: 404, body: "{}" }));
      await page.routeWebSocket(/ws\.bitget\.com/, (ws) => {
        socket = ws;
        ws.onMessage((m) => {
          if (m === "ping") return ws.send("pong");
          const msg = JSON.parse(m);
          for (const a of msg.args || []) {
            const key = `${a.channel}:${a.instId}`;
            if (msg.op === "subscribe") subscribed.add(key);
            else subscribed.delete(key);
            ws.send(JSON.stringify({ event: msg.op, arg: a }));
          }
        });
      });
    },
  });
  try {
    const { page } = app;
    const text = () => page.evaluate(() => document.body.innerText);

    // The watchlist row is priced from Bitget (no Bitget ticker reaches Binance).
    const watchRow = () =>
      page.evaluate(() => {
        const t = document.body.innerText;
        const i = t.indexOf("XYZUSDT.P", t.indexOf("PRICE"));
        return i < 0 ? "" : t.slice(i, i + 40).replace(/\s+/g, " ");
      });
    await page.waitForFunction(() => /XYZUSDT\.P\s+1\.23/.test(document.body.innerText), null, { timeout: 10000 });
    assert.match(await watchRow(), /XYZUSDT\.P 1\.23 [+-]\d/, "priced and with a change");
    assert.ok(subscribed.has("ticker:XYZUSDT"), "the row streams Bitget's ticker");

    // Search finds the Bitget-only perp.
    await page.mouse.click(400, 300);
    await page.keyboard.type("XYZ");
    const row = page.locator("button", { hasText: "Bitget" }).filter({ hasText: "XYZ" }).first();
    await row.waitFor({ timeout: 5000 });
    await row.click();
    await page.waitForTimeout(2000);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.symbol);
    assert.equal(stored, "BITGET:XYZUSDT.P");
    assert.ok(candleUrls.some((u) => /symbol=XYZUSDT/.test(u) && /granularity=5m/.test(u)), "charted from Bitget's klines");
    assert.ok(subscribed.has("candle5m:XYZUSDT"), "live klines subscribed");
    assert.ok(subscribed.has("trade:XYZUSDT"), "live trades subscribed");
    assert.match(await text(), /Bitget/, "the venue is named");

    // A trade moves the last price.
    const ts = String(Date.now());
    socket.send(JSON.stringify({
      action: "update",
      arg: { instType: "USDT-FUTURES", channel: "trade", instId: "XYZUSDT" },
      data: [
        { ts, price: "1.4321", size: "5", side: "buy", tradeId: "2" },
        { ts: String(Number(ts) - 5), price: "1.3000", size: "1", side: "buy", tradeId: "1" },
      ],
    }));
    // The precision is the magnitude guess (exchange-info is stubbed away): two decimals.
    await page.waitForFunction(() => /(^|\n)1\.43\n/.test(document.body.innerText), null, { timeout: 5000 });
    assert.ok(!/(^|\n)1\.30\n/.test(await text()), "the newest trade is the price, not the last one listed");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

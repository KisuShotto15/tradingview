// The chart's live bar only takes frames of the charted symbol. An ETH price
// (~1,470) was once painted into a BTC (~47,600) candle on a phone: one tick
// a giant candle down to the bottom of the pane, the next one fine again.
// Both tests feed a stubbed futures socket and read the legend's price.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const LEVEL = { btcusdt: 60000, ethusdt: 1500 };

async function run(foreign, switches) {
  const subs = new Set();
  const app = await openApp({
    price: (s) => (s.startsWith("ETH") ? 1500 : 60000),
    state: {
      symbol: "BTCUSDT.P",
      panes: [{ id: "p1", symbol: "BTCUSDT.P", timeframe: "5m" }],
      watchlists: [{ id: "w1", name: "Default", items: [{ type: "symbol", value: "BTCUSDT.P" }, { type: "symbol", value: "ETHUSDT.P" }] }],
      activeWatchlistId: "w1",
    },
    routes: async (page) => {
      await page.route(/fapi\.binance\.com\/fapi\/v1\/klines/, async (r) => {
        await new Promise((res) => setTimeout(res, 300));
        const { klines, JSON_HEADERS } = require("./lib.cjs");
        r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(klines(r.request().url(), (s) => (s.startsWith("ETH") ? 1500 : 60000))) }).catch(() => {});
      });
      await page.routeWebSocket(/fstream\.binance\.com\/market\/stream/, (ws) => {
        const mine = new Set();
        ws.onMessage((m) => {
          const msg = JSON.parse(m);
          for (const s of msg.params || []) (msg.method === "SUBSCRIBE" ? mine.add(s) : mine.delete(s));
          subs.clear(); for (const s of mine) subs.add(s);
          ws.send(JSON.stringify({ result: null, id: msg.id }));
        });
        let n = 0;
        const timer = setInterval(() => {
          const now = Date.now();
          for (const s of mine) {
            const sym = s.split("@")[0];
            const p = LEVEL[sym] * (1 + 0.001 * Math.sin(now / 3000));
            try {
              if (s.includes("@kline_")) {
                const t = Math.floor(now / 300000) * 300000;
                ws.send(JSON.stringify({ stream: s, data: { k: { t, o: String(p), h: String(p * 1.001), l: String(p * 0.999), c: String(p), v: "10", x: false } } }));
              } else if (s.includes("@aggTrade")) {
                ws.send(JSON.stringify({ stream: s, data: { s: sym.toUpperCase(), p: String(p), q: "1", T: now } }));
              }
            } catch { clearInterval(timer); }
          }
          // Last in the batch, so nothing of BTC's covers it before a read:
          // ETH frames on BTC's streams, as if routed to the wrong one.
          if (foreign && mine.has("btcusdt@kline_5m") && ++n % 3 === 0) {
            const t = Math.floor(now / 300000) * 300000;
            try {
              ws.send(JSON.stringify({ stream: "btcusdt@aggTrade", data: { s: "ETHUSDT", p: "1471.01", q: "1", T: now } }));
              ws.send(JSON.stringify({ stream: "btcusdt@kline_5m", data: { s: "ETHUSDT", k: { t, s: "ETHUSDT", o: "1470", h: "1472", l: "1467.1", c: "1471.01", v: "99999", x: false } } }));
            } catch { clearInterval(timer); }
          }
        }, 100);
        timer.unref();
        if (switches > 1) { const d = setTimeout(() => { try { ws.close(); } catch {} }, 700 + Math.random() * 1500); d.unref(); }
        ws.onClose(() => clearInterval(timer));
      });
    },
  });
  try {
    const { page } = app;
    const legend = () => page.evaluate(() => document.body.innerText.match(/BTCUSDT\.P[\s\S]{0,80}?([\d,]+\.\d+)/)?.[1]);
    const row = (s) => page.locator(`text=${s}`).last();
    const bad = []; const seen = [];
    for (let k = 0; k < switches; k++) {
      if (switches > 1) {
        await page.getByText("ETHUSDT.P", { exact: true }).first().click();
        await page.waitForTimeout(80 * (k + 1));
        await page.getByText("BTCUSDT.P", { exact: true }).first().click();
        // Read once BTC has loaded: until then the legend still shows the
        // previous symbol's last price, which is not what this is about.
        await page.waitForTimeout(1500);
      }
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(200);
        const lp = await page.evaluate(() => {
          // The chart's own legend: the nearest ancestor of the price pane's
          // canvas that holds a price, so the watchlist's rows are not read.
          const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
          const re = /^[\d,]+\.\d+$/;
          for (let el = c; el; el = el.parentElement) {
            const hit = [...el.querySelectorAll("span.font-semibold.tabular-nums")].map((e) => e.textContent).find((t) => re.test(t));
            if (hit) return hit;
          }
          return null;
        });
        seen.push(lp); if (lp && Number(lp.replace(/,/g, "")) < 10000) bad.push(lp);
      }
    }
    void row; void legend;
    assert.ok(seen.some((v) => v && Number(v.replace(/,/g, "")) > 50000), `the legend was read (${seen.slice(-3)})`);
    assert.deepEqual(bad, [], `no foreign price reached the chart (${bad.slice(0, 6)})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
}

test("a frame of another symbol on the charted symbol's stream is dropped", () => run(true, 1));

test("switching symbols back and forth, with the socket dropping, never feeds the old symbol into the chart", () => run(false, 4));

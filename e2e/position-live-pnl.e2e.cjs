/* The gateway's mark and P&L come from a status read every 20s that it
   answers from a context cached for up to a minute, so a position line priced
   from them lagged the candles by that much. The line is priced from the
   chart's own last price instead. Here the gateway reports a stale mark equal
   to the entry (P&L 0) while the candles sit around 61000-62000. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "content-type": "application/json",
};

const STATUS = {
  rules: { checklist: [], min_rr: 1.5, vwap_exchanges: ["binance"] },
  gates: { ok: true, blocks: [] },
  lock: null,
  accounts: [
    { exchange: "binance", env: "live", mode: "trade", dry_run: 0, enabled: 1, profile: "vwap",
      equity: { futures_equity: 5000, futures_available: 4000, total: 5000 } },
  ],
  positions: [
    { exchange: "binance", market: "futures", symbol: "BTCUSDT", side: "long", size: 0.1,
      entry: 61000, mark: 61000, upnl: 0, leverage: 5, stop: 59000 },
  ],
  swing_positions: [],
  open_orders: [],
  open_trades: [],
  equity: { now: 5000, total: 5000 },
  today: { trades: 0, pnl: 0 },
};

test("the position line's P&L follows the chart's live price, not the gateway's cached mark", async () => {
  const app = await openApp({
    state: { symbol: "BTCUSDT.P", panes: [{ id: "p1", symbol: "BTCUSDT.P", timeframe: "5m" }] },
    routes: async (page) => {
      await page.addInitScript(() => localStorage.setItem("tj_jwt", "jwt-123"));
      // A silent socket: the live price is the stubbed candles' last close.
      await page.routeWebSocket(/binance/, () => {});
      await page.route(/\/exec\//, (r) => {
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
        if (new URL(r.request().url()).pathname === "/exec/status")
          return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify(STATUS) });
        return r.fulfill({ status: 400, headers: CORS, body: JSON.stringify({ error: "unexpected" }) });
      });
    },
  });
  const { page } = app;
  try {
    // The position's chip on the entry line carries how far price has moved.
    const chip = page.locator("text=/^[+−]\\d+\\.\\d{2}%$/").first();
    await chip.waitFor({ timeout: 15000 });
    const txt = (await chip.textContent()).trim();
    const value = parseFloat(txt.replace(/[^\d.]/g, "")) * (txt.startsWith("−") ? -1 : 1);
    const last = await page.evaluate(() => {
      const m = document.body.innerText.match(/Binance\s+([\d,]+\.\d+)/);
      return m ? parseFloat(m[1].replace(/,/g, "")) : NaN;
    });
    const expected = ((last - 61000) / 61000) * 100;
    assert.ok(Math.abs(expected) >= 0.05, `the stub's close moved off the entry: ${last}`);
    // The gateway's own mark gives 0.00%.
    assert.ok(Math.abs(value - expected) < 0.02, `chip ${txt} priced from the live close ${last} (${expected.toFixed(2)}%)`);
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

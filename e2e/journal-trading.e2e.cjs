/* Trading goes through the trade journal's gateway (/exec/*), stubbed here:
   connecting is pasting the journal token, the ticket asks for side, entry,
   stop, target and the journal's checklist, shows the gateway's dry run, and
   sends /exec/order. No request goes to an exchange or to /api/trade/ for an
   order, and exchange keys left by an older build are wiped from storage. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "content-type": "application/json",
};

const CHECKLIST = ["VWAP reclaimed", "Volume confirms"];

const STATUS = {
  rules: { checklist: CHECKLIST, min_rr: 1.5, vwap_exchanges: ["binance"] },
  gates: { ok: true, blocks: [], risk_usd: 25, risk_pct: 0.5, base_equity: 5000 },
  lock: null,
  accounts: [
    { exchange: "binance", env: "live", mode: "trade", dry_run: 0, enabled: 1, profile: "vwap",
      equity: { futures_equity: 5000, futures_available: 4000, total: 5000 } },
  ],
  positions: [],
  swing_positions: [],
  open_orders: [],
  open_trades: [],
  equity: { now: 5000, total: 5000 },
  today: { trades: 0, pnl: 0 },
};

/** Answers every /exec/ request and records what was asked. */
function gateway(log) {
  return async (page) => {
    await page.route(/\/exec\//, async (r) => {
      const req = r.request();
      if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
      const path = new URL(req.url()).pathname;
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      log.push({ path, auth: req.headers()["authorization"], body });
      if (path === "/exec/status") return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify(STATUS) });
      if (path === "/exec/preview") {
        const missing = CHECKLIST.filter((c) => !body.checklist.includes(c));
        const res = missing.length
          ? { ok: false, errors: missing.map((c) => `Falta en el checklist: ${c}`), plan: { qty: 0.01 } }
          : { ok: true, errors: [], plan: { qty: 0.012, notional: 720, leverage: 5, risk_usd: 25, risk_pct: 0.5, loss_if_stop: 25.4, gain_if_tp: 49.1 } };
        return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify(res) });
      }
      if (path === "/exec/order") return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ ok: true, id: "t1" }) });
      return r.fulfill({ status: 400, headers: CORS, body: JSON.stringify({ error: "unexpected" }) });
    });
  };
}

test("connecting is pasting the journal token", async () => {
  const log = [];
  const app = await openApp({ state: { rightSidebarTab: "trade" }, routes: gateway(log) });
  const { page } = app;
  try {
    await page.getByRole("button", { name: "Connect journal" }).first().click();
    await page.getByRole("dialog").getByLabel("Journal token").fill("jwt-123");
    await page.getByRole("dialog").getByRole("button", { name: "Connect journal" }).click();
    await page.getByText("Send orders to").waitFor({ timeout: 10000 });
    const st = log.find((x) => x.path === "/exec/status");
    assert.ok(st, "the status was read");
    assert.strictEqual(st.auth, "Bearer jwt-123");
    assert.strictEqual(await page.evaluate(() => localStorage.getItem("tj_jwt")), "jwt-123");
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("the ticket sends the journal what it needs, and only once the checklist is done", async () => {
  const log = [];
  const tradeRoutes = [];
  const app = await openApp({
    state: {
      rightSidebarTab: "trade",
      symbol: "BTCUSDT.P",
      panes: [{ id: "p1", symbol: "BTCUSDT.P", timeframe: "5m" }],
    },
    routes: async (page) => {
      await page.addInitScript(() => {
        localStorage.setItem("tj_jwt", "jwt-123");
        // What an older build left behind: exchange keys in plain storage.
        if (!sessionStorage.getItem("e2e-keys")) {
          sessionStorage.setItem("e2e-keys", "1");
          localStorage.setItem("trading-store", JSON.stringify({
            version: 2, state: { exchange: "bybit", apiKey: "old-key", apiSecret: "old-secret", testnet: false },
          }));
        }
      });
      page.on("request", (req) => {
        if (/\/api\/trade\//.test(req.url()) && !/exchange-info/.test(req.url())) tradeRoutes.push(req.url());
      });
      await gateway(log)(page);
    },
  });
  const { page } = app;
  try {
    await page.getByText("You can trade").waitFor({ timeout: 15000 });

    const stored = await page.evaluate(() => localStorage.getItem("trading-store"));
    assert.ok(!/old-key|old-secret/.test(stored), `the old keys are gone: ${stored}`);
    assert.ok(/"exchange":"binance"/.test(stored), "a Bybit choice falls back to a journal account");

    await page.getByRole("button", { name: "Limit", exact: true }).click();
    await page.getByLabel("Entry price").fill("60000");
    await page.getByLabel("Stop loss").fill("59000");
    await page.getByLabel("Take profit").fill("62000");

    const errors = page.getByTestId("order-errors");
    await errors.waitFor({ timeout: 10000 });
    assert.match(await errors.innerText(), /VWAP reclaimed/);
    const buy = page.getByRole("button", { name: /^Buy/ }).last();
    assert.ok(await buy.isDisabled(), "no sending while the journal refuses");

    for (const item of CHECKLIST) await page.getByText(item, { exact: true }).click();
    await errors.waitFor({ state: "detached", timeout: 10000 });
    assert.match(await page.getByTestId("order-preview").innerText(), /0\.012/);

    await page.getByPlaceholder("Saved with the trade in the journal").fill("Reclaim at the open");
    await buy.click();
    await page.getByText("Order sent.").waitFor({ timeout: 10000 });

    const order = log.find((x) => x.path === "/exec/order");
    assert.ok(order, "the order went to the journal");
    assert.deepStrictEqual(
      { ...order.body },
      {
        strategy: "vwap", exchange: "binance", market: "futures", symbol: "BTCUSDT",
        side: "long", type: "limit", entry: 60000, stop: 59000, tp: 62000,
        checklist: CHECKLIST, notes: "Reclaim at the open",
      },
    );
    assert.strictEqual(order.auth, "Bearer jwt-123");
    assert.ok(log.some((x) => x.path === "/exec/status" && x !== log[0]), "the account was re-read");
    assert.deepStrictEqual(tradeRoutes, [], "nothing went through /api/trade/");
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("positions and working orders come from the journal, and an order is cancelled through it", async () => {
  const log = [];
  const status = {
    ...STATUS,
    positions: [{
      exchange: "binance", market: "futures", symbol: "ETHUSDT", side: "short", size: 0.5,
      entry: 3000, mark: 2950, upnl: 25, liq: 3600, leverage: 5, notional: 1475, stop: 3100, tp: 2800,
    }],
    open_orders: [{
      exchange: "binance", market: "futures", symbol: "SOLUSDT", reduce: false, side: "long",
      qty: 3, price: 140, cid: "tj-x", order_id: "777", ts: 1700000000, trade_id: "led-9",
    }],
  };
  const app = await openApp({
    mobile: true,
    routes: async (page) => {
      await page.addInitScript(() => localStorage.setItem("tj_jwt", "jwt-123"));
      await page.route(/\/exec\//, async (r) => {
        const req = r.request();
        if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
        const path = new URL(req.url()).pathname;
        log.push({ path, body: req.postData() ? JSON.parse(req.postData()) : null });
        const body = path === "/exec/status" ? status : { ok: true };
        return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify(body) });
      });
    },
  });
  const { page } = app;
  try {
    await page.getByRole("tab", { name: "Trade", exact: true }).click();
    await page.getByText("ETHUSDT", { exact: false }).first().waitFor({ timeout: 15000 });
    await page.getByText("1 pos · 1 ord").waitFor();
    await page.getByRole("button", { name: "Cancel order" }).click();
    for (let i = 0; i < 25 && !log.some((x) => x.path === "/exec/cancel"); i++) await page.waitForTimeout(200);
    const cancel = log.find((x) => x.path === "/exec/cancel");
    assert.deepStrictEqual(cancel && cancel.body, { id: "led-9" }, "a journal order is cancelled by its ledger id");
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// A market ticket has no entry price to type, and it used to draw nothing on
// the chart: the TP/SL could only be typed. Its staged line now sits on the
// live price with the TP/SL chips, and pressing one drops the level there.
test("a market ticket shows its line on the chart and places TP/SL from it", async () => {
  const log = [];
  const app = await openApp({
    state: {
      rightSidebarTab: "trade",
      symbol: "BTCUSDT.P",
      panes: [{ id: "p1", symbol: "BTCUSDT.P", timeframe: "5m" }],
    },
    routes: async (page) => {
      await page.addInitScript(() => {
        localStorage.setItem("tj_jwt", "jwt-123");
        localStorage.setItem("trading-store", JSON.stringify({ version: 3, state: { exchange: "binance", tradingPanelOpen: true } }));
      });
      await gateway(log)(page);
    },
  });
  const { page } = app;
  try {
    await page.getByText("You can trade").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Market", exact: true }).click();
    const marketTag = page.locator("svg text", { hasText: /^Market$/ });
    await marketTag.waitFor({ timeout: 10000 });

    const tpChip = page.locator("svg g", { has: page.locator("text", { hasText: /^TP$/ }) }).last();
    const box = await tpChip.boundingBox();
    assert.ok(box, "the TP chip is on the line");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const tp = await page.getByLabel("Take profit").inputValue();
    assert.ok(Number(tp) > 0, `the target was placed from the chart (${tp})`);

    const slChip = page.locator("svg g", { has: page.locator("text", { hasText: /^SL$/ }) }).last();
    const sb = await slChip.boundingBox();
    await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
    const sl = await page.getByLabel("Stop loss").inputValue();
    assert.ok(Number(sl) > 0 && Number(sl) < Number(tp), `the stop sits under the target on a buy (${sl} < ${tp})`);
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// The × on a market ticket's line only dropped the TP/SL: the line on the
// live price and its box stayed on the chart however many times it was pressed.
test("the × on a market ticket's line takes the line off the chart", async () => {
  const log = [];
  const app = await openApp({
    state: {
      rightSidebarTab: "trade",
      symbol: "BTCUSDT.P",
      panes: [{ id: "p1", symbol: "BTCUSDT.P", timeframe: "5m" }],
    },
    routes: async (page) => {
      await page.addInitScript(() => {
        localStorage.setItem("tj_jwt", "jwt-123");
        localStorage.setItem("trading-store", JSON.stringify({ version: 3, state: { exchange: "binance", tradingPanelOpen: true } }));
      });
      await gateway(log)(page);
    },
  });
  const { page } = app;
  try {
    await page.getByText("You can trade").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Market", exact: true }).click();
    const marketTag = page.locator("svg text", { hasText: /^Market$/ });
    await marketTag.waitFor({ timeout: 10000 });

    const close = page.locator("g", { has: marketTag }).last().locator("rect").last();
    const box = await close.boundingBox();
    assert.ok(box, "the × is on the line");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await marketTag.waitFor({ state: "detached", timeout: 5000 });
    assert.strictEqual(await page.locator("svg text", { hasText: /^Buy$/ }).count(), 0, "the line's Buy chip is gone too");

    // The Buy button brings the ticket and its line back.
    await page.getByTitle("Open a buy ticket").click();
    await marketTag.waitFor({ timeout: 10000 });
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

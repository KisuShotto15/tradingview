// Shared setup for the browser tests: a page on the dev server with every
// market-data request answered from a deterministic generator, so a test sees
// the same candles every run and never depends on the network.
const { chromium, devices } = require("playwright");

const BASE = process.env.E2E_BASE_URL || "http://localhost:3100";
const TF = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400, "1w": 604800 };

/** `price(symbol)` sets each symbol's level; the shape is the same for all. */
function klines(url, price = () => 60000, nowMs = Date.now()) {
  const u = new URL(url);
  const tf = TF[u.searchParams.get("interval")] || 300;
  const limit = Math.min(Number(u.searchParams.get("limit") || 500), 1000);
  const end = Number(u.searchParams.get("endTime") || nowMs);
  const sym = u.searchParams.get("symbol") || "";
  const level = price(sym);
  const last = Math.floor(Math.min(end, nowMs) / 1000 / tf) * tf;
  const out = [];
  for (let i = limit - 1; i >= 0; i--) {
    const t = last - i * tf;
    const b = level * (1 + 0.03 * Math.sin(t / 20000) + 0.005 * Math.sin(t / 1300));
    out.push([t * 1000, String(b), String(b * 1.001), String(b * 0.999), String(b * (1 + 0.0004 * Math.sin(t / 700))), "10"]);
  }
  return out;
}

const JSON_HEADERS = { "access-control-allow-origin": "*", "content-type": "application/json" };

/**
 * Open the app. Options:
 *  - mobile: emulate a Pixel 7
 *  - state: chart-store state to seed (merged over BTCUSDT 5m, one pane)
 *  - price: symbol → price level for the stubbed candles
 *  - clock: epoch ms to install a fake page clock at
 *  - now: () => epoch ms the stub treats as "now" (for a fake clock)
 */
async function openApp(opts = {}) {
  const browser = await chromium.launch();
  const ctx = opts.mobile
    ? await browser.newContext({ ...devices["Pixel 7"] })
    : await browser.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (opts.clock) await page.clock.install({ time: opts.clock });
  const state = {
    symbol: "BTCUSDT",
    timeframe: "5m",
    panes: [{ id: "p1", symbol: "BTCUSDT", timeframe: "5m" }],
    activePaneId: "p1",
    ...(opts.state || {}),
  };
  await page.addInitScript((st) => {
    if (sessionStorage.getItem("e2e-seeded")) return;
    sessionStorage.setItem("e2e-seeded", "1");
    localStorage.clear();
    localStorage.setItem("tv-gratis-chart-state", JSON.stringify({ version: 7, state: st }));
    // Next's dev overlay can sit over the bottom-left of the page.
    document.addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = "nextjs-portal{display:none!important}";
      document.head.appendChild(s);
    });
  }, state);
  const now = opts.now || (() => Date.now());
  const kl = (r) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(klines(r.request().url(), opts.price, now())) });
  await page.route(/api\.binance\.com\/api\/v3\/klines/, kl);
  await page.route(/fapi\.binance\.com\/fapi\/v1\/klines/, kl);
  // After the defaults: Playwright tries the most recently added route first.
  if (opts.routes) await opts.routes(page, { klines, JSON_HEADERS });
  for (let i = 0; i < 90; i++) {
    try {
      await page.goto(BASE + (opts.path || "/"), { timeout: 60000 });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (opts.clock) await page.clock.runFor(8000);
  else await page.waitForTimeout(6000);
  return { browser, ctx, page, errors, close: () => browser.close() };
}

/** The A button's state per pane: "on" or "off". */
function autoScaleStates(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('button[aria-label="Auto scale"]')].map((b) => b.getAttribute("aria-pressed") === "true" ? "on" : "off"),
  );
}

/** The largest canvas: the main price pane. */
function mainPlot(page) {
  return page.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return c.getBoundingClientRect().toJSON();
  });
}

module.exports = { openApp, klines, autoScaleStates, mainPlot, JSON_HEADERS };

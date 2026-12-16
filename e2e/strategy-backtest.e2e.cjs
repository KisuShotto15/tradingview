// The VWAP reversion backtest: its panel reads the report, and picking a trade
// moves the chart to Bitget BTC 5m, opens that day in replay and draws the
// trade; on a phone the sheet closes and a card steps through the trades.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { openApp, klines, JSON_HEADERS } = require("./lib.cjs");

const report = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/backtest/vwap-reversion.json"), "utf8"));
const newest = report.variants[0].trades.at(-1);
// A trade still open at 00:00 UTC, which now carries on into the next day.
const momentum = report.variants[0].trades.findLast((t) => t.entryKind === "band_jump");
const carried = report.variants[0].trades.find((t) => Math.floor(t.exitTime / 86400) > Math.floor(t.entryTime / 86400) && t.exitTime - t.entryTime < 86400);
const GRAN = { "1m": "1m", "5m": "5m", "15m": "15m", "1H": "1h", "4H": "4h", "1Dutc": "1d", "1Wutc": "1w" };

/** Bitget candles from the shared generator, at the newest trade's price so its levels are on screen. */
const candleEnds = [];

async function bitget(page) {
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/contracts/, (r) =>
    r.fulfill({
      status: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({ code: "00000", data: [{ symbol: "BTCUSDT", baseCoin: "BTC", quoteCoin: "USDT", symbolType: "perpetual", symbolStatus: "normal" }] }),
    }),
  );
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/(history-)?candles/, (r) => {
    const u = new URL(r.request().url());
    const b = new URL("https://x/klines");
    b.searchParams.set("interval", GRAN[u.searchParams.get("granularity")] || "5m");
    b.searchParams.set("limit", u.searchParams.get("limit") || "100");
    if (u.searchParams.get("endTime")) {
      b.searchParams.set("endTime", u.searchParams.get("endTime"));
      candleEnds.push(Number(u.searchParams.get("endTime")));
    }
    const rows = klines(b.toString(), () => newest.entry).map((x) => [String(x[0]), x[1], x[2], x[3], x[4], x[5], "0"]);
    r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ code: "00000", data: rows }) });
  });
  await page.route(/api\.bitget\.com\/api\/v2\/mix\/market\/tickers/, (r) =>
    r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ code: "00000", data: [] }) }),
  );
  await page.routeWebSocket(/ws\.bitget\.com/, () => {});
}

const shots = process.env.E2E_SHOTS;

test("desktop: the strategy tab lists trades and draws the picked one", async () => {
  const app = await openApp({ routes: bitget });
  try {
    const { page } = app;
    await page.click('button[aria-label="Strategy backtest"]');
    await page.waitForSelector("text=Expectancy", { timeout: 20000 });
    assert.ok(await page.locator("text=Rules compared").count());
    // Only the current and previous versions show until "More variants" is opened.
    assert.equal(await page.locator('[aria-label="Version"] button').count(), 2);
    assert.equal(await page.locator('[aria-pressed="true"]', { hasText: "Current version" }).count(), 1);
    assert.equal(await page.locator('select[aria-label="More variants"]').count(), 0);
    await page.click("text=More variants");
    await page.selectOption('select[aria-label="More variants"]', "vwap-div");
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[aria-label="Version"] [aria-pressed="true"]').count(), 0, "a hidden variant is picked");
    if (shots) await page.screenshot({ path: `${shots}/desktop-more.png` });
    await page.click('[aria-label="Version"] button >> text=Current version');
    await page.locator("li button").first().click();
    await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 10000 });
    await page.waitForTimeout(4000);
    const symbol = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.symbol);
    assert.equal(symbol, "BITGET:BTCUSDT.P");
    assert.ok(await page.locator(`text=SL `).count(), "the stop is drawn");
    assert.ok(await page.locator("text=Why it entered").count(), "the trade's detail is shown");
    if (shots) await page.screenshot({ path: `${shots}/desktop.png` });
    // The labels can be hidden so the candles under them show; the lines stay.
    const shown = await page.locator("text=RSI back").count();
    await page.click('button[aria-label="Hide labels"]');
    await page.waitForTimeout(300);
    assert.equal(await page.locator("text=RSI back").count(), shown - 1, "the signal labels are hidden");
    if (shots) await page.screenshot({ path: `${shots}/desktop-nolabels.png` });
    await page.click('button[aria-label="Show labels"]');
    await page.waitForTimeout(300);
    // Stepping to the previous trade keeps the chart on the strategy.
    await page.click('button[aria-label="Previous trade"]');
    await page.waitForTimeout(3000);
    assert.ok(await page.locator(`text=SL `).count(), "the previous trade is drawn");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("phone: the sheet opens from the menu and a trade goes to the chart", async () => {
  const app = await openApp({ mobile: true, routes: bitget });
  try {
    const { page } = app;
    await page.click('[aria-label="Menu"]');
    await page.click("text=Strategy backtest");
    await page.waitForSelector("text=Expectancy", { timeout: 20000 });
    if (shots) await page.screenshot({ path: `${shots}/phone-summary.png` });
    await page.locator("li button").first().scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: `${shots}/phone-list.png` });
    await page.locator("li button").first().click();
    await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 10000 });
    await page.waitForTimeout(4000);
    assert.equal(await page.locator('[role="dialog"][aria-label="Strategy backtest"]').count(), 0, "the sheet closed");
    assert.ok(await page.locator(`text=SL `).count(), "the stop is drawn");
    if (shots) await page.screenshot({ path: `${shots}/phone-chart.png` });
    await page.click('button[aria-label="Trade list"]');
    await page.waitForSelector("text=Why it entered", { timeout: 5000 });
    if (shots) await page.screenshot({ path: `${shots}/phone-detail.png` });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// The journal's automatic backtest section links each trade as /charts/?bt=<id>&v=<variant>.
test("link from the journal: the trade opens on the chart and the link is cleaned", async () => {
  for (const mobile of [false, true]) {
    const app = await openApp({ mobile, routes: bitget, path: `/?bt=${newest.id}&v=current` });
    try {
      const { page } = app;
      await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 20000 });
      await page.waitForTimeout(3000);
      assert.ok(await page.locator(`text=SL `).count(), "the stop is drawn");
      assert.ok(!page.url().includes("bt="), "the link parameters are removed");
      if (!mobile) assert.ok(await page.locator("text=Why it entered").count(), "the detail is open in the sidebar");
      if (shots) await page.screenshot({ path: `${shots}/link-${mobile ? "phone" : "desktop"}.png` });
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  }
});

test("a trade still open at 00:00 UTC opens with the next day's candles loaded", async () => {
  assert.ok(carried, "the report has a trade that carries past 00:00 UTC");
  candleEnds.length = 0;
  const app = await openApp({ routes: bitget, path: `/?bt=${carried.id}&v=current` });
  try {
    const { page } = app;
    await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 20000 });
    await page.waitForTimeout(3000);
    const dayEnd = (Math.floor(carried.entryTime / 86400) + 1) * 86400 * 1000;
    assert.ok(candleEnds.some((e) => e > dayEnd), "history was asked for past the entry day's close");
    assert.ok(await page.locator(`text=SL `).count(), "the stop is drawn");
    if (shots) await page.screenshot({ path: `${shots}/carried.png` });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a momentum trade shows its entry type and one mark on the chart", async () => {
  assert.ok(momentum, "the current version has a band-jump entry");
  const app = await openApp({ routes: bitget, path: `/?bt=${momentum.id}&v=current` });
  try {
    const { page } = app;
    await page.waitForSelector('button[aria-label="Next trade"]', { timeout: 20000 });
    await page.getByText("Momentum: jumped a whole band in one bar").waitFor({ timeout: 10000 });
    assert.equal(await page.getByText("Band jump", { exact: true }).count(), 1);
    assert.equal(await page.getByText("RSI back", { exact: true }).count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/momentum.png` });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("desktop: every right sidebar tab stays inside the sidebar at any width", async () => {
  for (const w of [200, 256, 340, 420, 460, 600]) {
    const app = await openApp({ state: { rightSidebarWidth: w }, routes: bitget });
    const { page } = app;
    try {
      const aside = await page.locator("aside").filter({ has: page.getByRole("button", { name: "Strategy backtest" }) }).boundingBox();
      for (const name of ["Watchlist", "Objects", "Trade", "Journal", "Alerts", "Strategy backtest"]) {
        const b = await page.getByRole("button", { name, exact: true }).first().boundingBox();
        assert.ok(b && b.width > 0, `${name} at ${w}px`);
        assert.ok(b.x >= aside.x - 1 && b.x + b.width <= aside.x + aside.width + 1, `${name} inside the ${w}px sidebar`);
      }
      if (shots) await page.screenshot({ path: path.join(shots, `tabs-${w}.png`), clip: { x: aside.x, y: aside.y, width: aside.width, height: 40 } });
      await page.getByRole("button", { name: "Strategy backtest" }).click();
      await page.waitForSelector("text=Expectancy", { timeout: 20000 });
    } finally {
      await app.close();
    }
  }
});

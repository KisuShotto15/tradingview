// The Low label of the high/low lines never lands on the last-price plate.
// When the live bar was making the low, with the close on it or a hair above,
// lightweight-charts' label stacking threw the Low label above the plate on
// one tick and under it on the next. Now a label that would overlap the plate
// is drawn by the chart as a tag right under the plate, and one clear of it is
// left to the library, drawn below the plate.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot, JSON_HEADERS } = require("./lib.cjs");

/** A falling series whose last bar closes on its own low, the lowest in view. */
function falling(url, gap) {
  const u = new URL(url);
  const tf = 86400;
  const limit = Math.min(Number(u.searchParams.get("limit") || 500), 1000);
  const last = Math.floor(Date.now() / 1000 / tf) * tf;
  const out = [];
  for (let i = limit - 1; i >= 0; i--) {
    const t = last - i * tf;
    const mid = 3 + i * 0.004 + 0.05 * Math.sin(i / 3);
    let o = mid + 0.02, h = mid + 0.06, l = mid - 0.06, c = mid - 0.02;
    if (i === 0) {
      o = 3.2; h = 3.25;
      l = 2.9; c = l + gap;
    }
    out.push([t * 1000, String(o), String(h), String(l), String(c), "10"]);
  }
  return out;
}

/** Page y of rows of the price axis painted in the High/Low label colour. */
const lowLabelRows = (page, plotRight) =>
  page.evaluate((plotRight) => {
    const rows = new Set();
    for (const cv of document.querySelectorAll(".tv-lightweight-charts canvas")) {
      const r = cv.getBoundingClientRect();
      if (r.left < plotRight - 2 || r.width > 200 || r.width < 20) continue;
      const k = cv.width / r.width;
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      for (let y = 0; y < cv.height; y++) {
        for (let x = 0; x < cv.width; x++) {
          const i = (y * cv.width + x) * 4;
          if (Math.abs(d[i] - 42) < 6 && Math.abs(d[i + 1] - 53) < 6 && Math.abs(d[i + 2] - 80) < 6 && d[i + 3] > 240) {
            rows.add(Math.round(r.top + y / k));
            break;
          }
        }
      }
    }
    return [...rows].sort((a, b) => a - b);
  }, plotRight);

const plateRect = (page) =>
  page.evaluate(() => {
    const p = [...document.querySelectorAll("div[title]")].find((d) => d.title.startsWith("Last price"));
    return p ? p.getBoundingClientRect().toJSON() : null;
  });

const CASES = [
  { name: "on the low", gap: 0, shown: false },
  { name: "a hair above the low", gap: 0.0001, shown: false },
  { name: "well above the low", gap: 0.15, shown: true },
];

for (const c of CASES) {
  test(`Low label stays off the plate with the close ${c.name}`, async () => {
    const app = await openApp({
      mobile: true,
      state: { symbol: "UNIUSDT", timeframe: "1d", panes: [{ id: "p1", symbol: "UNIUSDT", timeframe: "1d" }], showHighLowLines: true },
      routes: async (page) => {
        const f = (r) => r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(falling(r.request().url(), c.gap)) });
        await page.route(/api\.binance\.com\/api\/v3\/klines/, f);
      },
    });
    try {
      const { page } = app;
      const plot = await mainPlot(page);
      await page.waitForTimeout(800);
      const plate = await plateRect(page);
      assert.ok(plate, "the plate is shown");
      const rows = await lowLabelRows(page, plot.x + plot.width);
      // The High label is near the top of the pane; keep the rows from the plate down.
      const near = rows.filter((y) => y > plate.top - 30);
      const onPlate = near.filter((y) => y > plate.top + 1 && y < plate.bottom - 1);
      assert.deepEqual(onPlate, [], `no Low label on the plate (${plate.top}..${plate.bottom}): ${near[0]}..${near[near.length - 1]}`);
      if (c.shown) assert.ok(near.length > 5 && near[0] >= plate.bottom - 1, `Low label drawn below the plate (${near.length} rows from ${near[0]})`);
      else {
        assert.ok(near.every((y) => y >= plate.bottom - 1), "and not above it either");
        const tag = await page.evaluate(() => {
          const t = document.querySelector('[data-testid="low-tag"]');
          return t && getComputedStyle(t).display !== "none" ? { ...t.getBoundingClientRect().toJSON(), text: t.textContent } : null;
        });
        assert.ok(tag, "the Low tag is shown instead");
        assert.ok(Math.abs(tag.top - plate.bottom) <= 1, `tag right under the plate (${tag.top} vs ${plate.bottom})`);
        assert.ok(tag.left >= plot.x + plot.width - 1, "tag inside the price axis");
        assert.match(tag.text, /^2\.9/, "tag reads the low");
      }
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

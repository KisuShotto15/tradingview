// On a phone, the strong magnet lands a new point on the candle of the
// cursor's column however far above or below it the cursor is. It used to let
// go past the bar's high and low, so a cursor aimed into empty space placed a
// loose point: "the magnet does not work on mobile".
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const touch = (cdp, type, pts) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });

/** Page y span of the candle drawn in column `x` (coloured pixels only; the crosshair is grey). */
const candleSpan = (page, x) =>
  page.evaluate((x) => {
    const cv = [...document.querySelectorAll(".tv-lightweight-charts canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const r = cv.getBoundingClientRect();
    const k = cv.width / r.width;
    let lo = null, hi = null;
    for (let dx = -1; dx <= 1; dx++) {
      const px = cv.getContext("2d").getImageData(Math.round((x - r.left) * k) + dx, 0, 1, cv.height).data;
      for (let y = 0; y < cv.height; y++) {
        const i = y * 4;
        if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 30) {
          const py = r.top + y / k;
          lo = lo === null ? py : Math.min(lo, py);
          hi = hi === null ? py : Math.max(hi, py);
        }
      }
    }
    return lo === null ? null : { top: lo, bottom: hi };
  }, x);

async function placeAt(dy) {
  const app = await openApp({
    mobile: true,
    state: { magnetMode: true, magnetStrength: "strong", userEMAs: [], indicators: { volume: false }, showHighLowLines: false },
  });
  try {
    const { page } = app;
    await page.locator('[aria-label="Drawing tools"]').click();
    await page.getByRole("dialog", { name: "Drawings" }).getByText("Horizontal line", { exact: true }).first().click();
    await page.waitForTimeout(600);
    const plot = await mainPlot(page);
    const cdp = await page.context().newCDPSession(page);
    // Steer the cursor far up (or down): the pane clamps it at its edge.
    const fx = plot.x + plot.width * 0.3, fy = plot.y + plot.height * 0.5;
    await touch(cdp, "touchStart", [[fx, fy]]);
    for (let i = 1; i <= 20; i++) { await touch(cdp, "touchMove", [[fx, fy + (dy * i) / 20]]); await page.waitForTimeout(10); }
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(300);
    const aim = await page.evaluate(() => {
      const p = [...document.querySelectorAll("div")].find((d) => d.style.transform.startsWith("translate("));
      const m = p.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
      const o = p.offsetParent.getBoundingClientRect();
      return { x: o.x + Number(m[1]), y: o.y + Number(m[2]) };
    });
    // Hide the crosshair's dashes from the scan: they are grey, but be sure.
    const span = await candleSpan(page, aim.x);
    await touch(cdp, "touchStart", [[fx, fy]]);
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(500);
    const lineY = await page.evaluate(() => {
      const l = document.querySelector("[data-drawing-id] line");
      return l ? l.getBoundingClientRect().top : null;
    });
    assert.deepEqual(app.errors, []);
    return { aim, span, lineY };
  } finally {
    await app.close();
  }
}

for (const [name, dy] of [["above", -400], ["below", 400]]) {
  test(`mobile strong magnet: a cursor far ${name} the candle still lands on it`, async () => {
    const { aim, span, lineY } = await placeAt(dy);
    assert.ok(span, "found the candle in the cursor's column");
    assert.notEqual(lineY, null, "a line was drawn");
    assert.ok(
      lineY >= span.top - 3 && lineY <= span.bottom + 3,
      `the line (${lineY}) is on the candle (${span.top}..${span.bottom}), not at the cursor (${aim.y})`,
    );
  });
}

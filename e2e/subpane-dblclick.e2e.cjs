// Double-click in an indicator sub-pane: on the study's line it opens the
// study's settings; anywhere else in the pane it maximizes the pane over the
// whole chart, as TradingView does, and a second double-click restores it.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

/** Each pane's plot cell (top, height, left, width), top to bottom. */
const panes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".tv-lightweight-charts table tr")]
      .slice(0, -1) // the last row is the time axis
      .filter((tr) => tr.querySelectorAll("td").length >= 3) // not a separator
      .map((tr) => {
        const td = [...tr.querySelectorAll("td")].sort((a, b) => b.clientWidth - a.clientWidth)[0];
        return td ? td.getBoundingClientRect().toJSON() : null;
      })
      .filter((r) => r && r.width > 100)
      .map((r) => ({ top: r.top, height: r.height, left: r.left, width: r.width })),
  );

/** Page y of the RSI line (white) pixel in the RSI pane's column `x`. */
const whiteYAt = (page, pane, x) =>
  page.evaluate(
    ({ pane, x }) => {
      const cvs = [...document.querySelectorAll(".tv-lightweight-charts canvas")].filter((c) => {
        const r = c.getBoundingClientRect();
        return Math.abs(r.top - pane.top) < 2 && r.width > 100;
      });
      for (const cv of cvs) {
        const r = cv.getBoundingClientRect();
        const k = cv.width / r.width;
        const col = Math.round((x - r.left) * k);
        const px = cv.getContext("2d").getImageData(col, 0, 1, cv.height).data;
        // A 1px antialiased white line: the brightest neutral pixel, if bright enough.
        let best = -1;
        let bestV = 170;
        for (let y = 0; y < cv.height; y++) {
          const i = y * 4;
          const [R, G, B] = [px[i], px[i + 1], px[i + 2]];
          if (Math.max(R, G, B) - Math.min(R, G, B) < 20 && R > bestV) {
            bestV = R;
            best = y;
          }
        }
        if (best >= 0) return r.top + best / k;
      }
      return null;
    },
    { pane, x },
  );

test("sub-pane double-click: line opens settings, elsewhere maximizes and restores", async () => {
  const app = await openApp({ state: { indicators: { rsi: true, volume: true } } });
  try {
    const { page } = app;
    const before = await panes(page);
    assert.equal(before.length, 2, "price pane + RSI pane");
    const rsi = before[1];
    // A column where the line is crisp: on a steep stretch its antialiased
    // pixels never get bright enough to tell it from the background.
    let x = 0;
    let lineY = null;
    for (let f = 0.7; f > 0.4 && lineY === null; f -= 0.02) {
      x = Math.round(rsi.left + rsi.width * f);
      lineY = await whiteYAt(page, rsi, x);
    }
    assert.ok(lineY !== null, "found the RSI line");
    await page.mouse.move(x, lineY);
    await page.waitForTimeout(200);

    // On the line → the RSI's settings.
    await page.mouse.dblclick(x, lineY);
    const dlg = page.getByRole("dialog");
    await dlg.waitFor({ timeout: 3000 });
    assert.match(await dlg.innerText(), /RSI/);
    assert.equal((await panes(page))[1].height, rsi.height, "the line did not maximize");
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "detached", timeout: 3000 });

    // Away from the line → the pane fills the chart.
    const awayY = lineY - rsi.top > rsi.height / 2 ? rsi.top + 6 : rsi.top + rsi.height - 6;
    await page.mouse.dblclick(x, awayY);
    await page.waitForTimeout(400);
    const max = await panes(page);
    const total = before.reduce((s, p) => s + p.height, 0);
    assert.ok(max[1].height > total * 0.9, `RSI pane maximized (${max[1].height} of ${total})`);
    assert.equal(await page.getByRole("dialog").count(), 0, "no settings dialog");

    // Again → back to the layout it had.
    await page.mouse.move(x, max[1].top + 10);
    await page.waitForTimeout(200);
    const maxLineY = (await whiteYAt(page, max[1], x)) ?? max[1].top;
    const backY = maxLineY - max[1].top > max[1].height / 2 ? max[1].top + 10 : max[1].top + max[1].height - 10;
    await page.mouse.dblclick(x, backY);
    await page.waitForTimeout(400);
    const after = await panes(page);
    assert.ok(Math.abs(after[1].height - rsi.height) <= 2, `restored (${after[1].height} vs ${rsi.height})`);
    assert.ok(Math.abs(after[0].height - before[0].height) <= 2, "price pane restored");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// Double tap in an indicator sub-pane on a phone: like the desktop
// double-click, it maximizes the pane over the whole chart, and a second
// double tap restores it. Mobile browsers raise no `dblclick` from two taps
// on the chart, so this used to do nothing on a phone.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const touch = (cdp, type, pts) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });

const panes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".tv-lightweight-charts table tr")]
      .slice(0, -1)
      .filter((tr) => tr.querySelectorAll("td").length >= 3)
      .map((tr) => {
        const td = [...tr.querySelectorAll("td")].sort((a, b) => b.clientWidth - a.clientWidth)[0];
        return td ? td.getBoundingClientRect().toJSON() : null;
      })
      .filter((r) => r && r.width > 100)
      .map((r) => ({ top: r.top, height: r.height, left: r.left, width: r.width })),
  );

async function doubleTap(page, cdp, x, y) {
  for (let i = 0; i < 2; i++) {
    await touch(cdp, "touchStart", [[x, y]]);
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(400);
}

test("double tap in a sub-pane maximizes it and restores it on a phone", async () => {
  const app = await openApp({ mobile: true, state: { indicators: { rsi: true, volume: true } } });
  try {
    const { page } = app;
    const cdp = await page.context().newCDPSession(page);
    await page.waitForTimeout(800);
    const before = await panes(page);
    assert.equal(before.length, 2, "price pane + RSI pane");
    const rsi = before[1];
    const total = before.reduce((s, p) => s + p.height, 0);
    // Close to the pane's top edge: the RSI line lives around 30..70, well away.
    const x = Math.round(rsi.left + rsi.width * 0.5);
    await doubleTap(page, cdp, x, rsi.top + 4);
    const max = await panes(page);
    assert.ok(max[1].height > total * 0.9, `RSI pane maximized (${max[1].height} of ${total})`);

    await doubleTap(page, cdp, x, max[1].top + 4);
    const after = await panes(page);
    assert.ok(Math.abs(after[1].height - rsi.height) <= 2, `restored (${after[1].height} vs ${rsi.height})`);

    // Two taps far apart, or slow, are not a double tap.
    await touch(cdp, "touchStart", [[x, rsi.top + 4]]);
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(600);
    await touch(cdp, "touchStart", [[x, rsi.top + 4]]);
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(400);
    assert.ok(Math.abs((await panes(page))[1].height - rsi.height) <= 2, "slow taps did nothing");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

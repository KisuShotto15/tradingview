/* The mouse wheel over the price axis zooms that pane's price scale (the
   library only wheels the time axis), on a linear and on a log scale, and
   turns its auto scale off. Over the plot the wheel is left to the library,
   which zooms time, not price. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, autoScaleStates, mainPlot } = require("./lib.cjs");

/** Top y (CSS px) of the bright pixels in the upper 60% of the main pane:
 *  the candles' top edge, kept clear of the volume bars at the bottom. */
const inkTop = (page) =>
  page.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const w = c.width, h = Math.floor(c.height * 0.6);
    const d = c.getContext("2d").getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 300) n++;
      }
      if (n > 2) return y * (c.getBoundingClientRect().height / c.height);
    }
    return null;
  });

async function wheelAt(page, x, y, deltaY, times) {
  await page.mouse.move(x, y);
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(400);
}

async function setup(log) {
  const app = await openApp({ price: () => 60000 });
  const { page } = app;
  if (log) {
    await page.keyboard.press("Alt+KeyL");
    await page.waitForTimeout(600);
  }
  const plot = await mainPlot(page);
  return { app, page, plot, axisX: plot.x + plot.width + 25, midY: plot.y + plot.height * 0.45 };
}

for (const log of [false, true]) {
  test(`the wheel over the price axis zooms the price scale (${log ? "log" : "linear"})`, async () => {
    const { app, page, plot, axisX, midY } = await setup(log);
    try {
      const before = await inkTop(page);
      assert.ok(before !== null, "candles drawn");
      assert.equal((await autoScaleStates(page))[0], "on");

      if (!log) {
        // Over the plot: the library zooms time, the price axis is untouched.
        await wheelAt(page, plot.x + plot.width / 2, midY, -100, 3);
        assert.equal((await autoScaleStates(page))[0], "on", "a wheel over the plot leaves auto scale on");
      }

      // Over the axis, wheel out: the candles shrink toward the cursor, so
      // their top edge comes down. (On a log scale, passing prices to the
      // library's log range once put the chart at 10^60000, empty.)
      await wheelAt(page, axisX, midY, 100, 4);
      const out = await inkTop(page);
      assert.ok(out !== null && out > before + 15, `zoomed out: top ${before} -> ${out}`);
      assert.equal((await autoScaleStates(page))[0], "off", "zooming the axis turns auto scale off");

      // Wheel back in: the top edge goes up again.
      await wheelAt(page, axisX, midY, -100, 4);
      const back = await inkTop(page);
      assert.ok(back !== null && back < out - 15, `zoomed in: top ${out} -> ${back}`);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

/* Zooming the time axis refits the price axis with auto scale on. The refit
   glides over a few frames instead of jumping in one, and then settles. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

/** Distinct images of the main price axis, one sample per frame for `ms`. */
const axisFrames = (page, ms) =>
  page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const plot = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0].getBoundingClientRect();
        const axis = [...document.querySelectorAll("canvas")].find((c) => {
          const r = c.getBoundingClientRect();
          return r.left >= plot.right - 1 && r.top <= plot.top + 5 && r.bottom >= plot.bottom - 5 && r.width > 20;
        });
        const seen = [];
        const t0 = performance.now();
        const tick = () => {
          const img = axis.toDataURL();
          if (seen.at(-1) !== img) seen.push(img);
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else resolve({ changes: seen.length - 1, last: seen.at(-1) });
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );

test("the price axis eases to its new auto range after a time zoom", async () => {
  const app = await openApp({ price: () => 60000 });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    await page.mouse.move(plot.x + plot.width * 0.7, plot.y + plot.height * 0.4);
    const sampling = axisFrames(page, 900);
    // Four notches: a jumping axis changes once per notch, at most four times.
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -1500);
      await page.waitForTimeout(16);
    }
    const { changes } = await sampling;
    assert.ok(changes >= 8, `the axis moved over many frames, not once per notch (${changes})`);
    const settled = await axisFrames(page, 300);
    assert.equal(settled.changes, 0, "and then it stops");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

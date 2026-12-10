/* The mobile symbol / timeframe chips: holding one opens a wheel with the
   neighbouring values above (previous) and below (next), which turns with the
   finger and settles on release, committing the value at its centre. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

const rowsOf = (page) => page.evaluate(() => {
  const w = document.querySelector("[data-chip-wheel]");
  if (!w) return null;
  const out = {};
  for (const el of w.querySelectorAll("[data-wheel-offset]")) {
    if (Number(getComputedStyle(el).opacity) > 0.1) out[el.dataset.wheelOffset] = el.textContent;
  }
  return out;
});

test("holding the timeframe chip previews its neighbours and the wheel follows the finger", async () => {
  const app = await openApp({ mobile: true });
  const { page } = app;
  try {
    const chip = page.locator('button[aria-label^="Timeframe"]');
    const box = await chip.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.evaluate(() => {
      window.__ticks = 0;
      navigator.vibrate = () => { window.__ticks++; return true; };
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(150);
    const rest = await rowsOf(page);
    assert.ok(rest, "the wheel opens on press");
    assert.strictEqual(rest["0"], "5m");
    assert.ok(rest["-1"] && rest["1"], `both neighbours shown: ${JSON.stringify(rest)}`);
    const next = rest["1"];

    // Half a step: the wheel has moved but the value has not changed yet.
    await page.mouse.move(x, y - 10, { steps: 3 });
    const t = await page.evaluate(() => {
      const el = document.querySelector('[data-chip-wheel] [data-wheel-offset="0"]');
      return el && getComputedStyle(el).transform;
    });
    assert.ok(t && t !== "none" && !/, 0\)$/.test(t), `centre row moved with the finger: ${t}`);

    await page.mouse.move(x, y - 26, { steps: 4 });
    const moved = await rowsOf(page);
    assert.strictEqual(moved["0"], next, "one step up brings the next value to the centre");
    assert.strictEqual(await page.evaluate(() => window.__ticks), 1, "one vibration for the value change");

    // Two more values, one move each: a vibration for each.
    await page.mouse.move(x, y - 52, { steps: 2 });
    await page.mouse.move(x, y - 78, { steps: 2 });
    assert.strictEqual(await page.evaluate(() => window.__ticks), 3, "a vibration per value passed");
    await page.mouse.up();
    await page.waitForTimeout(400);
    assert.strictEqual(await page.locator("[data-chip-wheel]").count(), 0, "the wheel closes after settling");
    const tf = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state.timeframe);
    assert.notStrictEqual(tf, "5m", "the value under the finger is committed on release");
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

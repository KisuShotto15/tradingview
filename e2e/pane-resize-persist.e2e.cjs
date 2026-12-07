// A sub-pane dragged to a new height keeps it across a reload. The separator
// drag only changes lightweight-charts' stretch factors, which nothing saved,
// so every pane came back at its default height.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

/** The y of each pane separator's grab strip, top to bottom. */
function separators(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("div")]
      .filter((d) => d.style.cursor === "row-resize" && d.style.position === "absolute")
      .map((d) => d.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => Math.round(r.top + r.height / 2))
      .sort((a, b) => a - b),
  );
}

test("dragged pane heights survive a reload", async () => {
  const app = await openApp({ state: { indicators: { rsi: true, stochrsi: true, volume: true } } });
  try {
    const { page } = app;
    const before = await separators(page);
    assert.equal(before.length, 2, `two separators (${before})`);
    // Make the RSI pane 120px taller (drag its top separator up) and the
    // Stoch RSI pane 40px shorter (drag the one between them down).
    const x = 300;
    for (const [y, dy] of [[before[0], -120], [before[1] - 120 + 120, 40]]) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (dy * i) / 8);
      await page.mouse.up();
      await page.waitForTimeout(300);
    }
    const dragged = await separators(page);
    assert.ok(Math.abs(dragged[0] - (before[0] - 120)) < 6, `first separator moved (${before} → ${dragged})`);
    await page.reload();
    await page.waitForTimeout(6000);
    const after = await separators(page);
    for (let i = 0; i < 2; i++)
      assert.ok(Math.abs(after[i] - dragged[i]) < 6, `separator ${i} kept its place (${dragged} → ${after})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

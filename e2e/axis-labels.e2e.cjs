// The last-price plate stays inside the price scale, and no axis label hides
// under it — not even one at the very same price: lightweight-charts stacks
// its labels away from the plate's room instead.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const plateRect = (page) =>
  page.evaluate(() => {
    const p = [...document.querySelectorAll("div[title]")].find((d) => d.title.startsWith("Last price"));
    if (!p) return null;
    const spans = [...p.querySelectorAll("span")];
    return { ...p.getBoundingClientRect().toJSON(), overflow: spans.some((s) => s.scrollWidth > s.clientWidth + 1) };
  });

/** Page y of every row of the price axis painted in the drawings' blue. */
const blueAxisRows = (page, plotRight) =>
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
          if (d[i + 2] > 200 && d[i] < 90 && d[i + 1] > 60 && d[i + 1] < 140 && d[i + 3] > 200) {
            rows.add(Math.round(r.top + y / k));
            break;
          }
        }
      }
    }
    return [...rows].sort((a, b) => a - b);
  }, plotRight);

test("price axis: the plate fits the scale and no label hides under it", async () => {
  const app = await openApp({ state: { magnetMode: false, showHighLowLines: false } });
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    const plotRight = plot.x + plot.width;
    let plate = await plateRect(page);
    assert.ok(plate, "the last-price plate is shown");
    const vw = await page.evaluate(() => document.querySelector(".tv-lightweight-charts").getBoundingClientRect().right);
    assert.ok(plate.left >= plotRight - 1, `the plate starts at the scale (${plate.left} vs ${plotRight})`);
    assert.ok(plate.right <= vw + 1, `and ends inside it (${plate.right} vs ${vw})`);
    assert.ok(!plate.overflow, "its text fits");

    // Two horizontal lines: one at the last price, one just under it, where
    // the plate's change/countdown lines are.
    const place = async (y) => {
      await page.locator('[aria-label="Lines tools"]').click();
      await page.locator("[data-base-ui-portal]").getByText("Horizontal line", { exact: true }).click();
      await page.mouse.move(plot.x + plot.width * 0.4, y);
      await page.mouse.click(plot.x + plot.width * 0.4, y);
      await page.waitForTimeout(300);
    };
    await place(plate.top + 8);
    await place(plate.top + 22);
    await page.mouse.move(plot.x + 10, plot.y + plot.height - 10);
    await page.waitForTimeout(500);
    plate = await plateRect(page);
    const rows = await blueAxisRows(page, plotRight);
    assert.ok(rows.length > 10, `the two labels are drawn (${rows.length} rows)`);
    const under = rows.filter((y) => y > plate.top + 1 && y < plate.bottom - 1);
    assert.deepEqual(under, [], `no label under the plate (${plate.top}..${plate.bottom})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

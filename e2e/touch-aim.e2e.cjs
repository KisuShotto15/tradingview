// With a drawing tool armed on a phone, the finger steers the cursor by its
// own travel (a trackpad), it does not throw the cursor under itself; and a
// tap places the point where the cursor is.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const puckPos = (page) =>
  page.evaluate(() => {
    const p = [...document.querySelectorAll("div")].find((d) => d.style.transform.startsWith("translate(") && d.style.opacity === "1");
    if (!p) return null;
    const m = p.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  });

async function touch(cdp, type, pts) {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
}

test("an armed tool's cursor moves by the finger's travel, and a tap places at the cursor", async () => {
  const app = await openApp({ mobile: true, state: { magnetMode: false } });
  try {
    const { page } = app;
    await page.locator('[aria-label="Drawing tools"]').click();
    await page.getByRole("dialog", { name: "Drawings" }).getByText("Horizontal line", { exact: true }).first().click();
    await page.waitForTimeout(600);
    const plot = await mainPlot(page);
    const cdp = await page.context().newCDPSession(page);

    // Finger down well away from the cursor (seeded mid-plot), slide 40px down.
    const fx = plot.x + plot.width * 0.2, fy = plot.y + 40;
    await touch(cdp, "touchStart", [[fx, fy]]);
    await page.waitForTimeout(200);
    const start = await puckPos(page);
    for (let i = 1; i <= 8; i++) await touch(cdp, "touchMove", [[fx, fy + i * 5]]);
    await page.waitForTimeout(200);
    const moved = await puckPos(page);
    await touch(cdp, "touchEnd", []);
    assert.ok(start && moved, "the cursor is shown");
    const outer = await page.evaluate(() => {
      const p = [...document.querySelectorAll("div")].find((d) => d.style.transform.startsWith("translate("));
      return p.offsetParent.getBoundingClientRect().toJSON();
    });
    assert.ok(Math.abs(outer.x + start.x - fx) > 60, `the cursor did not jump to the finger (${outer.x + start.x} vs ${fx})`);
    assert.ok(Math.abs(moved.y - start.y - 40) < 3, `it moved by the finger's 40px (${moved.y - start.y})`);
    assert.ok(Math.abs(moved.x - start.x) < 3, "and not sideways");

    // A tap anywhere places the line at the cursor, not under the finger.
    await page.waitForTimeout(300);
    await touch(cdp, "touchStart", [[fx, fy]]);
    await touch(cdp, "touchEnd", []);
    await page.waitForTimeout(500);
    const lineY = await page.evaluate(() => {
      const l = document.querySelector("[data-drawing-id] line");
      return l ? Number(l.getAttribute("y1")) : null;
    });
    assert.notEqual(lineY, null, "a line was drawn");
    const cursorY = outer.y + moved.y - plot.y;
    assert.ok(Math.abs(lineY - cursorY) < 4, `the line is at the cursor (${lineY} vs ${cursorY}), not the finger (${fy - plot.y})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

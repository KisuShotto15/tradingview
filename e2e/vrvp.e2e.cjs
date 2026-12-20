// Visible Range Volume Profile: rows pinned to the plot's right edge, the POC
// painted across the whole plot, and the profile following a pan.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp } = require("./lib.cjs");

/** Coloured-pixel counts in the profile canvas, and the rows of a full-width line. */
const scan = (page) =>
  page.evaluate(() => {
    const cv = document.querySelector('[data-testid="vrvp"]');
    const ctx = cv.getContext("2d");
    const { width: w, height: h } = cv;
    const d = ctx.getImageData(0, 0, w, h).data;
    const alphaAt = (x, y) => d[(y * w + x) * 4 + 3];
    let right = 0, left = 0;
    for (let y = 0; y < h; y++) {
      if (alphaAt(w - 2, y) > 0) right++;
      if (alphaAt(Math.floor(w * 0.05), y) > 0) left++;
    }
    // The POC: a row painted white at both ends of the plot.
    const white = (x, y) => {
      const i = (y * w + x) * 4;
      return d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240 && d[i + 3] > 240;
    };
    const poc = [];
    for (let y = 0; y < h; y++) if (white(2, y) && white(w - 2, y)) poc.push(y);
    return { right, left, poc, h };
  });

test("VRVP draws the profile on the right and the POC across the plot", async () => {
  const app = await openApp({ state: { indicators: { vrvp: true, volume: false } } });
  try {
    const { page } = app;
    await page.waitForTimeout(1500);
    const a = await scan(page);
    assert.ok(a.right > a.h * 0.5, `rows reach the right edge (${a.right} of ${a.h})`);
    assert.ok(a.poc.length > 0, "the POC line spans the plot");
    // Far from the edge only the POC line itself is painted.
    assert.ok(a.left <= a.poc.length + 2, `nothing else on the left (${a.left})`);

    // The legend pill opens the settings.
    await page.getByText("VRVP 150 70").hover();
    await page.locator('[aria-label="Settings"]').last().click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor({ timeout: 3000 });
    assert.match(await dlg.innerText(), /Number of rows/);
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "detached", timeout: 3000 });

    // Pan: the profile is rebuilt from the bars now in view.
    const box = await page.locator(".tv-lightweight-charts").first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.4, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const b = await scan(page);
    assert.notDeepEqual(b.poc, a.poc, "the POC moved with the visible range");

    // Hide: the canvas is cleared.
    await page.getByText("VRVP 150 70").hover();
    // The legend's buttons show only while its pill is hovered (desktop).
    await page.locator('[class*="group/pill"]', { hasText: "VRVP 150 70" }).first().getByLabel("Hide").click();
    await page.waitForTimeout(300);
    const c = await scan(page);
    assert.equal(c.right, 0, "hidden profile draws nothing");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

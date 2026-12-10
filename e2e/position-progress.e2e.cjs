// A long/short position drawn over bars that have already printed shows how
// the trade went, as TradingView's does: the stretch from the entry to the
// current price (or to the level that closed it) is shaded over the box, and
// a dashed line runs from the fill to that point.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

test("a long placed in the past shades the stretch covered and draws the trade's path", async () => {
  const app = await openApp({ state: { magnetMode: true, magnetStrength: "strong" } });
  try {
    const { page } = app;
    await page.waitForTimeout(800);
    const plot = await mainPlot(page);
    await page.locator('[aria-label="Positions tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Long position", { exact: true }).click();
    // Entry on a bar well inside the series (the magnet puts it on that bar's
    // OHLC, so the bar reaches it), target a little above.
    const x = plot.x + plot.width * 0.4;
    const y = plot.y + plot.height * 0.5;
    await page.mouse.click(x, y);
    await page.mouse.click(x + plot.width * 0.3, y - plot.height * 0.1);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const path = document.querySelector("[data-position-path]");
      const band = document.querySelector("[data-position-progress]");
      return {
        path: path ? path.getBoundingClientRect().toJSON() : null,
        band: band ? band.getBoundingClientRect().toJSON() : null,
      };
    });
    assert.ok(info.path, "the dashed path is drawn");
    // The shading is painted by the chart under the candles now, not in the
    // overlay (see the test below).
    assert.equal(info.band, null, "no shaded rect over the candles");
    assert.ok(info.path.width > 5, `the path runs right from the fill (${info.path.width}px)`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

// The box's fills used to be SVG rects over the chart, which dimmed every
// candle inside the box. They are painted under the candles now: a pixel of a
// candle body inside the box keeps its exact colour, while the empty
// background around it takes the zone's tint.
test("a long's fills sit behind the candles", async () => {
  const app = await openApp({ state: { magnetMode: false } });
  try {
    const { page } = app;
    await page.waitForTimeout(800);
    const plot = await mainPlot(page);
    const pixels = async () => {
      const png = await page.screenshot({ clip: region });
      return page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return Array.from(ctx.getImageData(0, 0, img.width, img.height).data);
      }, png.toString("base64"));
    };
    await page.locator('[aria-label="Positions tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Long position", { exact: true }).click();
    await page.mouse.click(plot.x + plot.width * 0.2, plot.y + plot.height * 0.3);
    await page.mouse.click(plot.x + plot.width * 0.6, plot.y + plot.height * 0.1);
    await page.keyboard.press("Escape");
    // The box itself: its hit rect less the pills above and below and the
    // handle margin at the sides.
    const hit = await page.locator("[data-drawing-id] .drawing-hit").first().boundingBox();
    const region = {
      x: Math.round(hit.x + 12),
      y: Math.round(hit.y + 35),
      width: Math.round(hit.width - 24),
      height: Math.round(hit.height - 70),
    };
    await page.mouse.move(plot.x + 5, plot.y + 5);
    await page.waitForTimeout(400);
    const after = await pixels();
    // The same pixels without the drawing.
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    assert.equal(await page.locator("[data-drawing-id]").count(), 0, "undo removed the box");
    const before = await pixels();


    let candle = 0;
    let candleSame = 0;
    let bg = 0;
    let bgTinted = 0;
    for (let i = 0; i < before.length; i += 4) {
      const [r, g, b] = [before[i], before[i + 1], before[i + 2]];
      const same = Math.abs(r - after[i]) + Math.abs(g - after[i + 1]) + Math.abs(b - after[i + 2]) <= 3;
      // An opaque candle outline (the default palette's bodies are 30%
      // alpha, so the tint rightly shows through them, as in TradingView).
      const outline = [[0xb3, 0x9e, 0xd7], [0x7e, 0x5a, 0xbd]].some(
        ([R, G, B]) => Math.abs(r - R) + Math.abs(g - G) + Math.abs(b - B) <= 6,
      );
      if (outline) {
        candle++;
        if (same) candleSame++;
      } else if (Math.max(r, g, b) < 10) {
        bg++;
        if (!same) bgTinted++;
      }
    }
    assert.ok(candle > 30, `the region holds candle outlines (${candle} px)`);
    // Lines of the drawing (entry, 1R, the dashed path) may cross a few.
    assert.ok(candleSame / candle > 0.9, `outlines keep their colour (${candleSame}/${candle})`);
    assert.ok(bgTinted / bg > 0.5, `the background behind them is tinted (${bgTinted}/${bg})`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

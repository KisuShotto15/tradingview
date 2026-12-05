// The legend line stays inside the plot on a phone. It was capped at 88vw,
// which ignores the price axis: on a symbol whose axis is wide the change
// figure ran over the axis labels.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

for (const level of [4.2, 0.00012345, 98765.4321]) {
  test(`legend stays inside the plot (price ${level})`, async () => {
    const app = await openApp({
      mobile: true,
      price: () => level,
      state: { symbol: "UNIUSDT", timeframe: "1d", panes: [{ id: "p1", symbol: "UNIUSDT", timeframe: "1d" }] },
    });
    try {
      const { page } = app;
      const plot = await mainPlot(page);
      // Long-press to read a candle: the legend switches to O/H/L/C + change.
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, x, y) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      await touch("touchStart", plot.x + plot.width * 0.5, plot.y + 200);
      await page.waitForTimeout(700);
      await touch("touchMove", plot.x + plot.width * 0.5 + 2, plot.y + 200);
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const sym = [...document.querySelectorAll("span")].find((s) => s.textContent === "UNIUSDT" && s.closest(".absolute"));
        const row = sym.parentElement;
        const right = Math.max(...[...row.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right));
        // The price axis starts where the axis labels' canvas starts: the
        // narrowest canvas in the top pane row sits right of the plot.
        const top = sym.getBoundingClientRect().top;
        const axis = [...document.querySelectorAll("canvas")]
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.top <= top && r.bottom > top && r.width > 20 && r.width < window.innerWidth / 3)
          .sort((a, b) => b.left - a.left)[0];
        return { right, axisLeft: axis ? axis.left : null, text: row.innerText };
      });
      await touch("touchEnd");
      assert.ok(m.axisLeft, "found the price axis");
      assert.match(m.text, /%/, "the legend shows a change");
      assert.ok(m.right <= m.axisLeft, `legend ends at ${m.right}, axis starts at ${m.axisLeft}: ${m.text}`);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

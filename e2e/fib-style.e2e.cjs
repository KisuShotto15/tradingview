// A fib retracement can be set up the way TradingView's is: only the levels
// ticked (a typed one included), labels past the right end of each line, the
// bare ratio with no price. It used to draw a fixed ladder with "75.0%  price"
// at the left end and no way to change it.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const fibLabels = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("text[data-fib-level]")].map((t) => {
      const line = t.previousElementSibling;
      return {
        level: Number(t.getAttribute("data-fib-level")),
        text: t.textContent,
        x: Number(t.getAttribute("x")),
        lineRight: Math.max(Number(line.getAttribute("x1")), Number(line.getAttribute("x2"))),
        fill: t.getAttribute("fill"),
        y: line.getBoundingClientRect().top,
      };
    }),
  );

test("fib retracement takes a TradingView-style ladder and labels", async () => {
  const app = await openApp();
  try {
    const { page } = app;
    const plot = await mainPlot(page);
    await page.locator('[aria-label="Fibonacci tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Fib retracement", { exact: true }).click();
    const x1 = plot.x + plot.width * 0.3, x2 = plot.x + plot.width * 0.6;
    const y1 = plot.y + plot.height * 0.3, y2 = plot.y + plot.height * 0.7;
    await page.mouse.click(x1, y1);
    await page.mouse.click(x2, y2);
    await page.waitForTimeout(300);
    const before = await fibLabels(page);
    assert.equal(before.length, 7, "the default ladder");
    assert.match(before[0].text, /%/, "labelled in percent by default");
    // TradingView's orientation: 1 on the first point placed, 0 on the second.
    const at = (lv) => before.find((l) => l.level === lv).y;
    assert.ok(Math.abs(at(1) - y1) < 2 && Math.abs(at(0) - y2) < 2, `1 at the first point (${at(1)} vs ${y1}), 0 at the second (${at(0)} vs ${y2})`);

    // Select, then open its settings.
    const mid = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    await page.mouse.click(mid.x, mid.y);
    await page.mouse.dblclick(mid.x, mid.y);
    const grid = page.locator('[data-testid="fib-levels"]');
    await grid.waitFor();
    // Leave 0 and 1 on, turn every other level off, and type 0.75 into a spare row.
    const boxes = grid.locator('input[type="checkbox"]');
    const texts = grid.locator("input:not([type])");
    const n = await boxes.count();
    for (let i = 0; i < n; i++) {
      const v = await texts.nth(i).inputValue();
      const want = v === "0" || v === "1";
      if ((await boxes.nth(i).isChecked()) !== want) await boxes.nth(i).click();
    }
    const spare = (await texts.evaluateAll((els) => els.map((e) => e.value))).indexOf("1.272");
    await texts.nth(spare).fill("0.75");
    await boxes.nth(spare).click();
    await page.getByRole("button", { name: /^right$/i }).click();
    await page.getByLabel("Prices").uncheck();
    await page.getByLabel("Levels as percent").uncheck();
    await page.getByRole("button", { name: "Ok", exact: true }).click();
    await page.waitForTimeout(300);

    const after = await fibLabels(page);
    assert.deepEqual(after.map((l) => l.text), ["0", "0.75", "1"]);
    for (const l of after) assert.ok(l.x > l.lineRight, `label ${l.text} past the line's right end`);

    // The style carries over to the next fib.
    await page.locator('[aria-label="Fibonacci tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Fib retracement", { exact: true }).click();
    await page.mouse.click(x1, y1 + 20);
    await page.mouse.click(x2, y2 + 20);
    await page.waitForTimeout(300);
    const all = await fibLabels(page);
    assert.deepEqual(all.map((l) => l.text).sort(), ["0", "0", "0.75", "0.75", "1", "1"]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

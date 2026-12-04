// Saved layouts keep their own studies, timeframe and drawings: a "Swing"
// layout made from the header menu starts clean, and switching back to the
// first one brings its RSI 6, its timeframe and its line back.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, mainPlot } = require("./lib.cjs");

const pills = (page) =>
  page.evaluate(() => [...document.querySelectorAll("span.font-medium")].map((s) => s.textContent));
const lines = (page) => page.evaluate(() => document.querySelectorAll("[data-drawing-id]").length);

test("saved layouts: each keeps its own studies, timeframe and drawings", async () => {
  const app = await openApp({
    state: { timeframe: "5m", indicators: { rsi: true, volume: true }, config: { rsi: 6 } },
  });
  try {
    const { page } = app;
    await page.getByTestId("layout-name").waitFor();
    assert.equal(await page.getByTestId("layout-name").textContent(), "Main");

    // A line on the first layout.
    await page.locator('[aria-label="Lines tools"]').click();
    await page.locator("[data-base-ui-portal]").getByText("Horizontal line", { exact: true }).click();
    const plot = await mainPlot(page);
    await page.mouse.click(plot.x + plot.width * 0.5, plot.y + plot.height * 0.4);
    await page.waitForTimeout(400);
    assert.equal(await lines(page), 1, "line drawn");
    assert.ok((await pills(page)).includes("RSI 6"));

    // Create "Swing": default studies, same chart, no drawings.
    await page.getByLabel("Layout menu").click();
    await page.getByText("Create new layout…").click();
    await page.getByLabel("Layout name").fill("Swing");
    await page.getByRole("button", { name: "Create" }).click();
    await page.waitForTimeout(800);
    assert.equal(await page.getByTestId("layout-name").textContent(), "Swing");
    assert.equal(await lines(page), 0, "the new layout has no drawings");
    assert.ok((await pills(page)).includes("RSI 14"), "default RSI");
    await page.keyboard.press("Escape");
    await page.keyboard.type("4h");
    await page.waitForTimeout(1500);

    // Back to Main from Recently used.
    await page.getByLabel("Layout menu").click();
    await page.locator("[data-base-ui-portal]").getByText("Main", { exact: true }).click();
    await page.waitForTimeout(1000);
    assert.equal(await page.getByTestId("layout-name").textContent(), "Main");
    assert.equal(await lines(page), 1, "Main's line is back");
    assert.ok((await pills(page)).includes("RSI 6"), "Main's RSI 6 is back");
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem("tv-gratis-chart-state")).state);
    assert.equal(st.timeframe, "5m");
    const swing = st.savedLayouts.find((l) => l.name === "Swing");
    assert.equal(swing.state.timeframe, "4h", "Swing kept its 4h");
    assert.equal(await page.getByTestId("layout-status").textContent(), "Saved");

    // The round quick-switch buttons beside the name, as in the watchlist.
    await page.getByRole("tab", { name: "Layout Swing" }).click();
    await page.waitForTimeout(1000);
    assert.equal(await page.getByTestId("layout-name").textContent(), "Swing");
    assert.equal(await lines(page), 0, "Swing has no line");
    assert.equal(
      await page.getByRole("tab", { name: "Layout Swing" }).getAttribute("aria-selected"),
      "true",
    );
    await page.getByRole("tab", { name: "Layout Main" }).click();
    await page.waitForTimeout(1000);
    assert.equal(await lines(page), 1, "and back to Main's line");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

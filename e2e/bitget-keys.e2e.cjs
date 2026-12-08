/* Bitget as a trading venue: its keys carry a passphrase, so the credentials
   dialog asks for one, will not save without it, and every account request
   carries it with exchange=bitget. */
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, JSON_HEADERS } = require("./lib.cjs");

test("connecting Bitget asks for the passphrase and sends it", async () => {
  const seen = [];
  const app = await openApp({
    state: { rightSidebarTab: "trade" },
    routes: async (page) => {
      await page.route(/\/api\/trade\/(balance|sync)/, (r) => {
        seen.push(new URL(r.request().url()).searchParams);
        const sync = /sync/.test(r.request().url());
        r.fulfill({
          status: 200,
          headers: JSON_HEADERS,
          body: JSON.stringify(sync
            ? { balance: { data: [], error: null }, orders: { data: [], error: null }, positions: { data: [], error: null } }
            : [{ asset: "USDT", free: 100, locked: 0 }]),
        });
      });
    },
  });
  const { page } = app;
  try {
    await page.getByRole("button", { name: "Connect API" }).click();
    await page.getByRole("button", { name: "Bitget", exact: true }).click();
    await page.getByText("Bitget API Credentials").waitFor();
    assert.strictEqual(await page.getByRole("button", { name: "Demo", exact: true }).count(), 1);

    await page.getByPlaceholder("Enter your Bitget API Key").fill("bg_key");
    await page.getByPlaceholder("Enter your Bitget API Secret").fill("bg_secret");
    const save = page.getByRole("button", { name: "Save", exact: true });
    assert.ok(await save.isDisabled(), "no save without the passphrase");
    await page.getByPlaceholder("Enter your Bitget API Passphrase").fill("bg_pass");
    assert.ok(await save.isEnabled());

    await page.getByRole("button", { name: /Test connection/ }).click();
    // The dialog remounts once credentials are set (the order panel swaps its
    // connect gate for the form), so read what was sent, not the banner.
    for (let i = 0; i < 50 && !seen.some((p) => p.get("exchange") === "bitget"); i++) {
      await page.waitForTimeout(200);
    }
    const bal = seen.find((p) => p.get("exchange") === "bitget");
    assert.ok(bal, "a Bitget request was made");
    assert.strictEqual(bal.get("apiPassphrase"), "bg_pass");
    assert.strictEqual(bal.get("testnet"), "true");
    assert.deepStrictEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

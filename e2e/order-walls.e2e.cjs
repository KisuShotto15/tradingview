// Order walls: Binance spot's book for BTC, kept from a REST snapshot plus the
// diff stream (both stubbed here), drawn as a heatmap of where walls stood
// (recorded in IndexedDB, so it survives a reload) and the current book as a
// histogram on the plot's right edge.
const { test } = require("node:test");
const assert = require("node:assert");
const { openApp, JSON_HEADERS } = require("./lib.cjs");

const SNAP = {
  lastUpdateId: 1000,
  bids: [["59995", "2"], ["59500", "300"], ["59000", "40"]],
  asks: [["60005", "2"], ["60600", "800"]],
};

async function routes(page) {
  await page.route(/api\.binance\.com\/api\/v3\/depth/, (r) =>
    r.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify(SNAP) }),
  );
  await page.routeWebSocket(/stream\.binance\.com:9443\/ws\/btcusdt@depth/, (ws) => {
    let id = 1001;
    const timer = setInterval(() => {
      try {
        ws.send(JSON.stringify({ e: "depthUpdate", U: id, u: id, b: [["59995", String(2 + (id % 3))]], a: [] }));
      } catch {
        clearInterval(timer);
      }
      id++;
    }, 500);
    // Unref'd: the browser closing does not always close the mock, and a live
    // interval would keep the test process from exiting.
    timer.unref();
    ws.onClose(() => clearInterval(timer));
  });
  // Coinbase's BTC-USD book: 250 more on the 59500 wall, 100 at 61000, and a
  // lowball bid at a cent that must not count.
  await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => {
    ws.onMessage(() => {
      ws.send(JSON.stringify({ type: "subscriptions", channels: [] }));
      ws.send(
        JSON.stringify({
          type: "snapshot",
          product_id: "BTC-USD",
          bids: [["59501", "250"], ["59990", "1"], ["0.01", "11379"]],
          asks: [["60010", "1"], ["61000", "100"]],
        }),
      );
      const timer = setInterval(() => {
        try {
          ws.send(JSON.stringify({ type: "l2update", product_id: "BTC-USD", changes: [["buy", "59990", "1.5"]] }));
        } catch {
          clearInterval(timer);
        }
      }, 500);
      timer.unref();
      ws.onClose(() => clearInterval(timer));
    });
  });
}

/** The newest recorded column, as bucket → size per side. */
const lastColumn = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("kisu-order-walls", 1);
        req.onsuccess = () => {
          const all = req.result.transaction("columns").objectStore("columns").getAll();
          all.onsuccess = () => {
            const c = all.result.sort((a, b) => b.t - a.t)[0];
            const side = (arr) => {
              const m = {};
              for (let i = 0; i < arr.length; i += 2) m[arr[i]] = arr[i + 1];
              return m;
            };
            resolve(c ? { bids: side(c.bids), asks: side(c.asks) } : null);
          };
        };
      }),
  );

/** Pixels per region of the chart's canvases, kept for a later diff. */
const grab = (page, name) =>
  page.evaluate((name) => {
    const out = [];
    for (const cv of document.querySelectorAll(".tv-lightweight-charts canvas")) {
      if (cv.width < 400) continue;
      out.push({ w: cv.width, h: cv.height, d: cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data });
    }
    window[name] = out;
  }, name);

/** Changed pixels between two grabs, in the left 70% and the right 6% of the plot. */
const diff = (page, a, b) =>
  page.evaluate(([a, b]) => {
    let left = 0, right = 0;
    window[a].forEach((A, k) => {
      const B = window[b][k];
      if (!B || B.w !== A.w) return;
      for (let y = 0; y < A.h; y++)
        for (let x = 0; x < A.w; x++) {
          const i = (y * A.w + x) * 4;
          if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) < 30) continue;
          if (x < A.w * 0.7) left++;
          else if (x > A.w * 0.8) right++;
        }
    });
    return { left, right };
  }, [a, b]);

test("order walls: heatmap from recorded history and the live book on the right", async () => {
  const app = await openApp({
    state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50 } },
    price: () => 60000,
    routes,
  });
  try {
    const { page } = app;
    // Ten hours of recorded walls at 59500 (bid) and 60600 (ask).
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("kisu-order-walls", 1);
          req.onupgradeneeded = () => req.result.createObjectStore("columns", { keyPath: ["s", "t"] }).createIndex("t", "t");
          req.onsuccess = () => {
            const tx = req.result.transaction("columns", "readwrite");
            const st = tx.objectStore("columns");
            const now = Date.now();
            for (let t = now - 10 * 3600_000; t < now - 20_000; t += 60_000)
              st.put({ s: "BTCUSDT", t, bids: [59500, 300], asks: [60600, 800] });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await page.reload();
    await page.waitForTimeout(9000);

    assert.ok(await page.getByText("Walls 50").first().isVisible(), "legend pill");
    await grab(page, "__shown");
    await page.getByText("Walls 50").first().hover();
    // The legend's buttons show only while its pill is hovered (desktop).
    await page.locator('[class*="group/pill"]', { hasText: "Walls 50" }).first().getByLabel("Hide").click();
    await page.waitForTimeout(600);
    await grab(page, "__hidden");
    const d = await diff(page, "__shown", "__hidden");
    assert.ok(d.left > 2000, `heatmap drawn across the past (${d.left} px)`);
    assert.ok(d.right > 200, `current book drawn on the right (${d.right} px)`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

for (const coinbase of [true, false]) {
  test(`order walls ${coinbase ? "sum Coinbase into Binance's book" : "can leave Coinbase out"}`, async () => {
    const app = await openApp({
      state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50, wallsCoinbase: coinbase } },
      price: () => 60000,
      routes,
    });
    try {
      await app.page.waitForTimeout(14_000);
      const col = await lastColumn(app.page);
      assert.ok(col, "a column was recorded");
      assert.equal(col.bids[59500], coinbase ? 550 : 300, "the 59500 wall");
      assert.equal(col.asks[61000], coinbase ? 100 : undefined, "Coinbase-only wall");
      assert.equal(col.bids[0], undefined, "a lowball bid a cent off is not a wall");
      assert.deepEqual(app.errors, []);
    } finally {
      await app.close();
    }
  });
}

test("order walls draw the server's history where this device recorded nothing", async () => {
  const now = Date.now();
  const rows = [];
  // Nine hours of one-minute snapshots from both exchanges, ending an hour ago.
  for (let t = Math.floor((now - 10 * 3600_000) / 60_000) * 60_000; t < now - 3600_000; t += 60_000) {
    rows.push({ t, exchange: "binance", bids: [59500, 300], asks: [60600, 800] });
    rows.push({ t, exchange: "coinbase", bids: [59500, 100], asks: [] });
  }
  const asked = [];
  const app = await openApp({
    state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50 } },
    price: () => 60000,
    routes: async (page) => {
      await routes(page);
      await page.route(/\/rest\/v1\/order_wall_snapshots/, (r) => {
        const cors = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-expose-headers": "content-range",
        };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
        const url = new URL(r.request().url());
        asked.push(url.search);
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 1000);
        const page = rows.slice(offset, offset + limit);
        return r.fulfill({ status: 200, headers: { ...cors, ...JSON_HEADERS }, body: JSON.stringify(page) });
      });
    },
  });
  try {
    const { page } = app;
    await page.waitForTimeout(9000);
    assert.ok(asked.length >= 2, `paged through the rows (${asked.length} requests)`);
    assert.ok(asked[0].includes("symbol=eq.BTCUSDT"), asked[0]);
    await grab(page, "__shown");
    await page.getByText("Walls 50").first().hover();
    // The legend's buttons show only while its pill is hovered (desktop).
    await page.locator('[class*="group/pill"]', { hasText: "Walls 50" }).first().getByLabel("Hide").click();
    await page.waitForTimeout(600);
    await grab(page, "__hidden");
    const d = await diff(page, "__shown", "__hidden");
    assert.ok(d.left > 2000, `server history drawn across the past (${d.left} px)`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("order walls ask the server again for the minutes missed while in the background", async () => {
  const now = Date.now();
  const rows = [];
  const add = (from, to) => {
    for (let t = Math.floor(from / 60_000) * 60_000; t < to; t += 60_000) {
      rows.push({ t, exchange: "binance", bids: [59500, 300], asks: [] });
    }
  };
  // What the server holds when the app starts: up to three hours ago.
  add(now - 6 * 3600_000, now - 3 * 3600_000);
  const asked = [];
  const app = await openApp({
    state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50, wallsCoinbase: false } },
    price: () => 60000,
    routes: async (page) => {
      await routes(page);
      await page.route(/\/rest\/v1\/order_wall_snapshots/, (r) => {
        const cors = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-expose-headers": "content-range",
        };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
        const url = new URL(r.request().url());
        const since = Number((url.searchParams.get("t") ?? "gte.0").split(".")[1]);
        asked.push(since);
        const body = rows.filter((x) => x.t >= since).slice(0, 1000);
        return r.fulfill({ status: 200, headers: { ...cors, ...JSON_HEADERS }, body: JSON.stringify(body) });
      });
    },
  });
  try {
    const { page } = app;
    await page.waitForTimeout(3000);
    assert.equal(asked.length, 1, "one ask at start");
    const newest = rows.at(-1).t;
    // The server went on recording while the tab was away.
    add(now - 3 * 3600_000, now);
    await page.waitForTimeout(20_500); // past the minimum gap between asks
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(1500);
    assert.equal(asked.length, 2, `asked again on wake (${asked.length})`);
    assert.equal(asked[1], newest + 1, "only for what it lacks");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("a deep wall stays one block across server history whose book did not reach it", async () => {
  // The recorder sees about ±$2000 of the book; the browser sees far deeper.
  // Its minute columns used to count as "the wall is gone" at every price,
  // so a deep wall drawn from this device's history was cut away a few
  // seconds after a reload, once the server rows arrived.
  const now = Date.now();
  const rows = [];
  for (let t = Math.floor((now - 7 * 3600_000) / 60_000) * 60_000; t < now - 900_000; t += 60_000) {
    rows.push({ t, exchange: "binance", bids: [59500, 300], asks: [60600, 800] });
  }
  const app = await openApp({
    state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50, wallsMaxQty: 500, wallsCoinbase: false } },
    price: () => 60000,
    routes: async (page) => {
      await routes(page);
      await page.route(/\/rest\/v1\/order_wall_snapshots/, (r) => {
        const cors = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-expose-headers": "content-range",
        };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
        const url = new URL(r.request().url());
        const since = Number((url.searchParams.get("t") ?? "gte.0").split(".")[1]);
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const body = rows.filter((x) => x.t >= since).slice(offset, offset + 1000);
        return r.fulfill({ status: 200, headers: { ...cors, ...JSON_HEADERS }, body: JSON.stringify(body) });
      });
    },
  });
  try {
    const { page } = app;
    // This device saw a 900 BTC wall at 54000 nine to seven hours ago and
    // again in the last ten minutes.
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open("kisu-order-walls", 1);
          req.onsuccess = () => {
            const tx = req.result.transaction("columns", "readwrite");
            const st = tx.objectStore("columns");
            const now = Date.now();
            for (let t = now - 9 * 3600_000; t < now - 7 * 3600_000; t += 10_000) st.put({ s: "BTCUSDT", t, bids: [54000, 900], asks: [] });
            for (let t = now - 600_000; t < now - 30_000; t += 10_000) st.put({ s: "BTCUSDT", t, bids: [54000, 900], asks: [] });
            tx.oncomplete = () => resolve();
          };
        }),
    );
    await page.reload();
    await page.waitForTimeout(8000);
    // Zoom the price axis out until 54000 is in view.
    const plot = await page.evaluate(() => {
      const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
      return c.getBoundingClientRect().toJSON();
    });
    await page.mouse.move(plot.right + 30, plot.top + plot.height / 2);
    for (let i = 0; i < 14; i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(50);
    }
    await page.mouse.move(plot.left + 10, plot.bottom - 10);
    await page.waitForTimeout(1500);
    // The wall is blue (at or past "Blue from"): count blue pixels right of the
    // middle of the plot, low down where only the deep wall is drawn: only
    // server columns were recorded there, and their book never reached it.
    const blue = await page.evaluate(() => {
      let n = 0;
      for (const cv of document.querySelectorAll(".tv-lightweight-charts canvas")) {
        if (cv.width < 400) continue;
        const { width: w, height: h } = cv;
        const d = cv.getContext("2d").getImageData(Math.floor(w * 0.55), Math.floor(h * 0.75), Math.floor(w * 0.35), Math.floor(h * 0.25)).data;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 40 && Math.abs(d[i + 1] - 132) < 30 && d[i + 2] > 220) n++;
      }
      return n;
    });
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.ok(blue > 200, `the deep wall spans the server-only stretch (${blue} blue px)`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("order walls draw no history until the server has answered", async () => {
  // Drawn from this device's columns alone, the history hatched every hour
  // the app was closed and bridged walls across them; a few seconds later the
  // server rows filled the hatch and cut those walls. It now waits for them.
  const now = Date.now();
  let answered = false;
  let reloaded = false;
  const app = await openApp({
    state: { indicators: { walls: true, volume: false, rsi: false }, config: { wallsMinAge: 2, wallsMinQty: 50, wallsMaxQty: 2000, wallsCoinbase: false } },
    price: () => 60000,
    routes: async (page) => {
      await routes(page);
      await page.route(/\/rest\/v1\/order_wall_snapshots/, async (r) => {
        const cors = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-expose-headers": "content-range",
        };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
        const counts = reloaded;
        await new Promise((res) => setTimeout(res, 6000));
        if (counts) answered = true;
        const body = [{ t: Math.floor((now - 3600_000) / 60_000) * 60_000, exchange: "binance", bids: [59000, 100], asks: [] }];
        return r.fulfill({ status: 200, headers: { ...cors, ...JSON_HEADERS }, body: JSON.stringify(body) }).catch(() => {});
      });
    },
  });
  try {
    const { page } = app;
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open("kisu-order-walls", 1);
          req.onsuccess = () => {
            const tx = req.result.transaction("columns", "readwrite");
            const st = tx.objectStore("columns");
            const now = Date.now();
            for (let t = now - 600_000; t < now - 30_000; t += 10_000) st.put({ s: "BTCUSDT", t, bids: [59500, 3000], asks: [] });
            tx.oncomplete = () => resolve();
          };
        }),
    );
    const blue = () =>
      page.evaluate(() => {
        let n = 0;
        for (const cv of document.querySelectorAll(".tv-lightweight-charts canvas")) {
          if (cv.width < 400) continue;
          const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
          for (let i = 0; i < d.length; i += 4) if (d[i] < 40 && Math.abs(d[i + 1] - 132) < 30 && d[i + 2] > 220) n++;
        }
        return n;
      });
    reloaded = true;
    await page.reload();
    await page.waitForTimeout(3500);
    assert.equal(answered, false, "the server stub is still holding its answer");
    assert.equal(await blue(), 0, "no history is drawn before the server answers");
    await page.waitForTimeout(5000);
    assert.ok(await blue() > 50, "the history is drawn once the server has answered");
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test("order walls are BTC only", async () => {
  const app = await openApp({
    state: {
      symbol: "ETHUSDT",
      panes: [{ id: "p1", symbol: "ETHUSDT", timeframe: "5m" }],
      indicators: { walls: true, volume: false, rsi: false },
    },
    price: () => 3000,
    routes,
  });
  try {
    assert.ok(await app.page.getByText("BTC only").first().isVisible());
  } finally {
    await app.close();
  }
});

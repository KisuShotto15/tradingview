/**
 * Kisu Charts order-walls recorder (Cloudflare Worker, cron every minute).
 *
 * Takes one snapshot of the BTC spot book on Binance and on Coinbase, reduces
 * each to $10 buckets of at least 10 BTC near the price (snapshotOf) and
 * stores one row per exchange in Supabase's `order_wall_snapshots`. Once an
 * hour it deletes rows older than `KEEP_DAYS`.
 *
 * Sized for the Workers Free plan's 10ms of CPU per run, measured from a cold
 * start: Binance's 5000-level depth takes ~6.5ms and Coinbase's 1000-level
 * public book ~2ms, so each exchange has its own cron (two triggers, both
 * every minute) rather than sharing one run. Coinbase's full book takes
 * ~13ms on its own, which is why it is not used here.
 * Binance's main API refuses US addresses, and a Worker may run there, so
 * the depth comes from Binance's public market-data mirror.
 *
 * All the logic is in src/lib/orderbook/server-history.ts (tested in the
 * app's suite); this file is only I/O.
 */
import { parseBinanceDepth, parseCoinbaseBook, snapshotOf, type BookLevels } from "../../../src/lib/orderbook/server-history";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

const SYMBOL = "BTCUSDT";
const KEEP_DAYS = 7;
const SOURCES: Array<{ cron: string; exchange: string; url: string; parse: (j: unknown) => BookLevels }> = [
  {
    cron: "* * * * *",
    exchange: "binance",
    url: `https://data-api.binance.vision/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
    parse: parseBinanceDepth,
  },
  {
    cron: "0-59 * * * *",
    exchange: "coinbase",
    url: "https://api.coinbase.com/api/v3/brokerage/market/product_book?product_id=BTC-USD&limit=1000",
    parse: parseCoinbaseBook,
  },
];

async function run(env: Env, cron: string, nowMs: number): Promise<void> {
  const t = Math.floor(nowMs / 60_000) * 60_000;
  const rows: Array<{ symbol: string; exchange: string; t: number; bids: number[]; asks: number[] }> = [];
  // An unknown trigger string (one edited in the dashboard) runs both.
  const mine = SOURCES.filter((s) => s.cron === cron);
  await Promise.all(
    (mine.length ? mine : SOURCES).map(async (s) => {
      try {
        const r = await fetch(s.url, { headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error(`${s.exchange} ${r.status}`);
        const snap = snapshotOf(s.parse(await r.json()));
        if (snap.mid !== null) rows.push({ symbol: SYMBOL, exchange: s.exchange, t, bids: snap.bids, asks: snap.asks });
      } catch (e) {
        // One exchange failing must not cost the other's row.
        console.error(String(e));
      }
    }),
  );
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/order_wall_snapshots";
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
  if (rows.length) {
    const r = await fetch(base, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal,resolution=ignore-duplicates" },
      body: JSON.stringify(rows),
    });
    if (!r.ok) console.error(`insert ${r.status} ${await r.text()}`);
  }
  if (new Date(t).getUTCMinutes() === 0 && cron === SOURCES[0].cron) {
    const cutoff = t - KEEP_DAYS * 86_400_000;
    await fetch(`${base}?t=lt.${cutoff}`, { method: "DELETE", headers });
  }
}

export default {
  async scheduled(event: { cron: string; scheduledTime: number }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(run(env, event.cron, event.scheduledTime ?? Date.now()));
  },
};

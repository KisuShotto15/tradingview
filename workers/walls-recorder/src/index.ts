/**
 * Kisu Charts order-walls recorder (Cloudflare Worker, run every minute by
 * Supabase pg_cron through POST /run, or by its own cron triggers).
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
  /** Old kisu-charts project, written with its service key while it is kept. */
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Shared project (Portfolio): written through record_order_walls with the
   * trigger token, so no service key lives here. Public values, in wrangler.toml. */
  PORTFOLIO_URL?: string;
  PORTFOLIO_KEY?: string;
  /** Shared with the Supabase pg_cron job that calls /run; see README. */
  TRIGGER_TOKEN?: string;
}

const SYMBOL = "BTCUSDT";
const KEEP_DAYS = 7;
const SOURCES: Array<{ cron: string; exchange: string; url: string; fallbacks?: string[]; parse: (j: unknown) => BookLevels }> = [
  {
    cron: "* * * * *",
    exchange: "binance",
    url: `https://data-api.binance.vision/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
    fallbacks: [
      `https://api-gcp.binance.com/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
      `https://api1.binance.com/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
      `https://api4.binance.com/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
      `https://api.binance.com/api/v3/depth?symbol=${SYMBOL}&limit=5000`,
    ],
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
        // Binance refuses some regions per host (403/451), and which hosts it
        // refuses has changed over time, so try its mirrors in turn.
        let r: Response | null = null;
        const tried: string[] = [];
        for (const u of [s.url, ...(s.fallbacks ?? [])]) {
          r = await fetch(u, { headers: { Accept: "application/json" } });
          if (r.ok) break;
          tried.push(`${new URL(u).host} ${r.status}`);
        }
        if (tried.length) console.log(`${s.exchange}: ${tried.join(", ")}`);
        if (!r || !r.ok) throw new Error(`${s.exchange} failed`);
        const snap = snapshotOf(s.parse(await r.json()));
        if (snap.mid !== null) rows.push({ symbol: SYMBOL, exchange: s.exchange, t, bids: snap.bids, asks: snap.asks });
      } catch (e) {
        // One exchange failing must not cost the other's row.
        console.error(String(e));
      }
    }),
  );
  const prune = new Date(t).getUTCMinutes() === 0 && cron === SOURCES[0].cron;
  const cutoff = t - KEEP_DAYS * 86_400_000;
  const writes: Promise<void>[] = [];
  if (env.PORTFOLIO_URL && env.PORTFOLIO_KEY && env.TRIGGER_TOKEN && (rows.length || prune)) {
    writes.push((async () => {
      const r = await fetch(env.PORTFOLIO_URL!.replace(/\/$/, "") + "/rest/v1/rpc/record_order_walls", {
        method: "POST",
        headers: { apikey: env.PORTFOLIO_KEY!, "Content-Type": "application/json" },
        body: JSON.stringify({ token: env.TRIGGER_TOKEN, rows, prune_before: prune ? cutoff : null }),
      });
      if (!r.ok) console.error(`portfolio ${r.status} ${await r.text()}`);
    })());
  }
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/order_wall_snapshots";
    const headers = {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    };
    writes.push((async () => {
      if (rows.length) {
        const r = await fetch(base, {
          method: "POST",
          headers: { ...headers, Prefer: "return=minimal,resolution=ignore-duplicates" },
          body: JSON.stringify(rows),
        });
        if (!r.ok) console.error(`insert ${r.status} ${await r.text()}`);
      }
      if (prune) await fetch(`${base}?t=lt.${cutoff}`, { method: "DELETE", headers });
    })());
  }
  await Promise.all(writes);
}

/** Constant-time string comparison, so the token cannot be guessed by timing. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default {
  /**
   * `POST /run?exchange=binance|coinbase`, called every minute by Supabase's
   * pg_cron (the Free plan allows 5 cron triggers per account, and an account
   * already using them has none left for this). One call per exchange, so each
   * gets its own 10ms of CPU, as with the two crons.
   */
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(req.url);
    if (req.method !== "POST" || url.pathname !== "/run") return new Response("Not found", { status: 404 });
    const token = req.headers.get("x-trigger-token") ?? "";
    if (!env.TRIGGER_TOKEN || !sameToken(token, env.TRIGGER_TOKEN)) return new Response("Forbidden", { status: 403 });
    const src = SOURCES.find((s) => s.exchange === url.searchParams.get("exchange"));
    if (!src) return new Response("Unknown exchange", { status: 400 });
    ctx.waitUntil(run(env, src.cron, Date.now()));
    return new Response("ok");
  },

  async scheduled(event: { cron: string; scheduledTime: number }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(run(env, event.cron, event.scheduledTime ?? Date.now()));
  },
};

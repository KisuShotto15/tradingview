/**
 * Kisu Charts background alerts watcher (Cloudflare Worker, cron every minute).
 *
 * Reads every enabled alert from Supabase with the service role — standalone
 * alerts from `user_alerts`, line alerts from `user_drawings.alert` — fetches
 * the candles they need from Binance / Bybit, and for each one that fired:
 * records it (so the app shows it and does not fire it again) and pushes a
 * notification to every device the user subscribed.
 *
 * All decisions are in src/lib/alerts/watch.ts (tested in the app's suite);
 * this file is only I/O.
 */
import type { Candle } from "../../../src/lib/binance/types";
import type { PriceAlert } from "../../../src/lib/store/alerts-store";
import type { Drawing, AlertConfig } from "../../../src/lib/drawings/types";
import { evaluateAlert, evaluateDrawing, klinesUrl, needsFor, parseKlines, venueFor } from "../../../src/lib/alerts/watch";
import { buildPushRequest, type VapidKeys } from "../../../src/lib/push/webpush";

interface Env {
  APP_URL: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
}

interface AlertRowDb {
  id: string;
  user_id: string;
  data: PriceAlert | null;
}
interface DrawingRowDb {
  id: string;
  user_id: string;
  symbol: string;
  kind: string;
  data: Record<string, unknown>;
  alert: AlertConfig | null;
}
interface SubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

function db(env: Env) {
  const base = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/";
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
  return {
    async get<T>(path: string): Promise<T[]> {
      const r = await fetch(base + path, { headers });
      if (!r.ok) throw new Error(`GET ${path.split("?")[0]}: ${r.status}`);
      return (await r.json()) as T[];
    },
    async patch(path: string, body: unknown) {
      const r = await fetch(base + path, { method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`PATCH ${path.split("?")[0]}: ${r.status}`);
    },
    async del(path: string) {
      await fetch(base + path, { method: "DELETE", headers });
    },
  };
}

const fmt = (n: number) => (Math.abs(n) >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : n.toPrecision(4));

async function run(env: Env, nowMs: number) {
  const sb = db(env);
  const [alertRows, drawingRows] = await Promise.all([
    sb.get<AlertRowDb>("user_alerts?enabled=eq.true&deleted=eq.false&select=id,user_id,data"),
    sb.get<DrawingRowDb>("user_drawings?alert->>enabled=eq.true&select=id,user_id,symbol,kind,data,alert"),
  ]);

  // One candle request per symbol and timeframe, however many alerts share it.
  const want = new Map<string, { symbol: string; tf: string; limit: number }>();
  const need = (symbol: string, tf: string, limit: number) => {
    const k = `${symbol}|${tf}`;
    const cur = want.get(k);
    if (!cur || cur.limit < limit) want.set(k, { symbol, tf, limit });
  };
  const alerts = alertRows.filter((r) => r.data && venueFor(r.data.symbol));
  const expired = alerts.filter((r) => r.data!.expiresAt && r.data!.expiresAt < nowMs);
  const live = alerts.filter((r) => !expired.includes(r));
  for (const r of live) {
    const n = needsFor(r.data!);
    need(r.data!.symbol, n.tf, n.limit);
  }
  const drawings = drawingRows.filter((r) => venueFor(r.symbol));
  for (const r of drawings) need(r.symbol, "1m", 3);

  const candles = new Map<string, Candle[]>();
  await Promise.all(
    [...want.entries()].map(async ([k, { symbol, tf, limit }]) => {
      const v = venueFor(symbol)!;
      try {
        const r = await fetch(klinesUrl(v, tf, limit));
        if (r.ok) candles.set(k, parseKlines(v, await r.json()));
      } catch {
        // one symbol failing must not stop the others
      }
    }),
  );

  const fired: { userId: string; title: string; body: string; tag: string }[] = [];
  const stamp = new Date(nowMs).toISOString();

  for (const r of expired) {
    const data = { ...r.data!, enabled: false, updatedAt: nowMs };
    await sb.patch(`user_alerts?user_id=eq.${r.user_id}&id=eq.${encodeURIComponent(r.id)}`, { enabled: false, data, updated_ms: nowMs });
  }

  for (const r of live) {
    const a = r.data!;
    const bars = candles.get(`${a.symbol}|${needsFor(a).tf}`);
    if (!bars) continue;
    const v = evaluateAlert({ ...a, id: r.id, enabled: true }, bars, nowMs, fmt);
    if (!v.hit) continue;
    const once = a.trigger === "once";
    const data = { ...a, enabled: !once, lastTriggeredAt: nowMs, updatedAt: nowMs };
    await sb.patch(`user_alerts?user_id=eq.${r.user_id}&id=eq.${encodeURIComponent(r.id)}`, {
      enabled: !once,
      data,
      updated_ms: nowMs,
      last_triggered_at: stamp,
    });
    fired.push({ userId: r.user_id, title: a.message || `${a.symbol} alert`, body: v.detail ?? "", tag: `alert-${r.id}` });
  }

  for (const r of drawings) {
    const bars = candles.get(`${r.symbol}|1m`);
    if (!bars) continue;
    const d = { id: r.id, symbol: r.symbol, kind: r.kind, alert: r.alert, ...r.data } as Drawing;
    const v = evaluateDrawing(d, bars, nowMs, fmt);
    if (!v.hit) continue;
    await sb.patch(`user_drawings?id=eq.${r.id}`, { alert: { ...r.alert, lastTriggeredAt: nowMs }, updated_at: stamp });
    fired.push({ userId: r.user_id, title: `${r.symbol} alert`, body: v.detail ?? "", tag: `line-${r.id}` });
  }

  if (fired.length === 0) return { checked: live.length + drawings.length, fired: 0 };

  const vapid: VapidKeys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT };
  const users = [...new Set(fired.map((f) => f.userId))];
  for (const userId of users) {
    const subs = await sb.get<SubRow>(`push_subscriptions?user_id=eq.${userId}&select=endpoint,p256dh,auth`);
    for (const f of fired.filter((x) => x.userId === userId)) {
      const payload = JSON.stringify({ title: f.title, body: f.body, tag: f.tag, url: env.APP_URL });
      for (const s of subs) {
        try {
          const res = await fetch(s.endpoint, await buildPushRequest(s, payload, vapid));
          // Gone: the browser unsubscribed or the app was uninstalled.
          if (res.status === 404 || res.status === 410) {
            await sb.del(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`);
          }
        } catch {
          // a dead endpoint must not stop the others
        }
      }
    }
  }
  return { checked: live.length + drawings.length, fired: fired.length };
}

const worker = {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(run(env, Date.now()));
  },
};

export default worker;

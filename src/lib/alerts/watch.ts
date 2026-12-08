/**
 * The background alerts watcher's decisions, kept pure so the Worker
 * (workers/alerts-watcher) is only I/O and this can be tested here.
 *
 * Every minute the Worker loads the enabled alerts, fetches candles, and asks
 * `evaluate` whether each one fired. It runs once a minute, so it looks at the
 * bar that has just closed and compares its **high and low** (not only its
 * close) with the level: a spike through the level and back inside the minute
 * still counts, which a last-price check once a minute would miss.
 *
 * Imports are type-only (or relative), so the Worker's bundler needs none of
 * the app's `@/` alias.
 */
import type { Candle } from "../binance/types";
import type { PriceAlert } from "../store/alerts-store";
import type { Drawing } from "../drawings/types";
import { rsi, macd } from "../indicators/index";
import { priceLevelFor } from "./alert-eval";

/** Where a chart symbol's candles come from, for the exchanges the watcher reads. */
export interface Venue {
  exchange: "binance-spot" | "binance-perp" | "bybit" | "bitget";
  /** The bare exchange symbol (no `BYBIT:`/`BITGET:` prefix, no `.P`). */
  raw: string;
}

/** Null for symbols no exchange streams (stocks, macro, synthetic). */
export function venueFor(symbol: string): Venue | null {
  let s = symbol.trim().toUpperCase();
  let bybit = false;
  let bitget = false;
  if (s.startsWith("BYBIT:")) {
    bybit = true;
    s = s.slice(6);
  } else if (s.startsWith("BITGET:")) {
    bitget = true;
    s = s.slice(7);
  } else if (s.startsWith("BINANCE:")) {
    s = s.slice(8);
  }
  const perp = s.endsWith(".P");
  if (perp) s = s.slice(0, -2);
  if (!/^[A-Z0-9]{2,30}$/.test(s)) return null;
  if (bybit) return { exchange: "bybit", raw: s };
  if (bitget) return { exchange: "bitget", raw: s };
  return { exchange: perp ? "binance-perp" : "binance-spot", raw: s };
}

const INTERVAL_SEC: Record<string, number> = {
  "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
  "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "12h": 43200,
  "1d": 86400, "1w": 604800,
};

export function intervalSec(tf: string): number {
  return INTERVAL_SEC[tf] ?? 60;
}

const BYBIT_INTERVAL: Record<string, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30",
  "1h": "60", "2h": "120", "4h": "240", "6h": "360", "12h": "720",
  "1d": "D", "1w": "W",
};

/** Bitget granularities; the daily and longer ones on the UTC day. */
const BITGET_GRANULARITY: Record<string, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1H", "2h": "2H", "4h": "4H", "6h": "6Hutc", "12h": "12Hutc",
  "1d": "1Dutc", "1w": "1Wutc",
};

export function klinesUrl(v: Venue, tf: string, limit: number): string {
  if (v.exchange === "bitget") {
    return `https://api.bitget.com/api/v2/mix/market/candles?productType=USDT-FUTURES&symbol=${v.raw}&granularity=${BITGET_GRANULARITY[tf] ?? "1m"}&limit=${limit}`;
  }
  if (v.exchange === "bybit") {
    return `https://api.bybit.com/v5/market/kline?category=linear&symbol=${v.raw}&interval=${BYBIT_INTERVAL[tf] ?? "1"}&limit=${limit}`;
  }
  const host = v.exchange === "binance-perp" ? "https://fapi.binance.com/fapi/v1" : "https://api.binance.com/api/v3";
  return `${host}/klines?symbol=${v.raw}&interval=${tf}&limit=${limit}`;
}

/** Oldest first, every venue. */
export function parseKlines(v: Venue, body: unknown): Candle[] {
  const rows: unknown[] =
    v.exchange === "bybit"
      ? [...(((body as { result?: { list?: unknown[] } })?.result?.list ?? []) as unknown[])].reverse()
      : v.exchange === "bitget"
        ? (((body as { data?: unknown[] })?.data ?? []) as unknown[])
        : Array.isArray(body)
          ? body
          : [];
  return rows.map((r) => {
    const a = r as (string | number)[];
    return {
      time: Math.floor(Number(a[0]) / 1000),
      open: Number(a[1]),
      high: Number(a[2]),
      low: Number(a[3]),
      close: Number(a[4]),
      volume: Number(a[5]),
    } as Candle;
  });
}

/** Bars that have closed by `nowMs`; the live bar is dropped. */
export function closedBars(bars: Candle[], tf: string, nowMs: number): Candle[] {
  const sec = intervalSec(tf);
  return bars.filter((b) => (b.time + sec) * 1000 <= nowMs);
}

/**
 * Whether the bar that just closed should be looked at on this run. The cron
 * fires every minute, so a bar is "new" for the first ~70s after it closes;
 * without this an hourly RSI cross would fire on every run for an hour.
 */
export function justClosed(bar: Candle, tf: string, nowMs: number, windowMs = 70_000): boolean {
  const close = (bar.time + intervalSec(tf)) * 1000;
  return close <= nowMs && nowMs - close < windowMs;
}

type Direction = "cross" | "cross-up" | "cross-down";

const DIRECTION: Record<string, Direction> = {
  crossing: "cross",
  "crossing-up": "cross-up",
  "crossing-down": "cross-down",
};

/** Did `bar`, opening after a close of `prevClose`, cross `level`? */
export function barCrosses(level: number, prevClose: number, bar: Candle, dir: Direction): boolean {
  const up = prevClose < level && bar.high >= level;
  const down = prevClose > level && bar.low <= level;
  return dir === "cross" ? up || down : dir === "cross-up" ? up : down;
}

/** Did a series step from `prev` to `curr` across `level`? */
function stepCrosses(level: number, prev: number, curr: number, dir: Direction): boolean {
  const up = prev < level && curr >= level;
  const down = prev > level && curr <= level;
  return dir === "cross" ? up || down : dir === "cross-up" ? up : down;
}

/** Recently fired (by this watcher or by an open app): skip, so one cross is one notification. */
export const DEDUPE_MS = 120_000;

export interface Verdict {
  hit: boolean;
  /** Notification body when hit. */
  detail?: string;
}

/** Candles the alert needs: timeframe and how many. */
export function needsFor(a: PriceAlert): { tf: string; limit: number } {
  const source = a.source ?? "price";
  if (source === "price") return { tf: "1m", limit: 3 };
  return { tf: a.timeframe ?? "1m", limit: 300 };
}

/**
 * A standalone alert against candles of `needsFor(a).tf`, oldest first,
 * including the live bar (dropped here).
 */
export function evaluateAlert(a: PriceAlert, bars: Candle[], nowMs: number, fmt = (n: number) => String(n)): Verdict {
  if (!a.enabled) return { hit: false };
  if (a.lastTriggeredAt && nowMs - a.lastTriggeredAt < DEDUPE_MS) return { hit: false };
  const { tf } = needsFor(a);
  const closed = closedBars(bars, tf, nowMs);
  if (closed.length < 2) return { hit: false };
  const bar = closed[closed.length - 1];
  if (!justClosed(bar, tf, nowMs)) return { hit: false };
  const dir = DIRECTION[a.condition] ?? "cross";
  const source = a.source ?? "price";

  if (source === "price") {
    const prev = closed[closed.length - 2].close;
    return barCrosses(a.value, prev, bar, dir)
      ? { hit: true, detail: `${a.symbol} crossed ${fmt(a.value)} · last ${fmt(bar.close)}` }
      : { hit: false };
  }
  if (source === "rsi") {
    const series = rsi(closed, a.params?.rsi ?? 14);
    if (series.length < 2) return { hit: false };
    const p = series[series.length - 2].value, c = series[series.length - 1].value;
    return stepCrosses(a.value, p, c, dir)
      ? { hit: true, detail: `${a.symbol} RSI ${c.toFixed(1)} (${tf})` }
      : { hit: false };
  }
  // MACD crossing its signal == histogram crossing zero.
  const series = macd(closed, a.params?.macdFast ?? 12, a.params?.macdSlow ?? 26, a.params?.macdSignal ?? 9);
  if (series.length < 2) return { hit: false };
  const p = series[series.length - 2].histogram, c = series[series.length - 1].histogram;
  return stepCrosses(0, p, c, dir)
    ? { hit: true, detail: `${a.symbol} MACD ${c >= 0 ? "above" : "below"} signal (${tf})` }
    : { hit: false };
}

/** A drawing-attached alert (horizontal line/ray, trend line, ray) against 1m candles. */
export function evaluateDrawing(d: Drawing, bars: Candle[], nowMs: number, fmt = (n: number) => String(n)): Verdict {
  const al = d.alert;
  if (!al?.enabled) return { hit: false };
  if (al.lastTriggeredAt && nowMs - al.lastTriggeredAt < DEDUPE_MS) return { hit: false };
  const closed = closedBars(bars, "1m", nowMs);
  if (closed.length < 2) return { hit: false };
  const bar = closed[closed.length - 1];
  if (!justClosed(bar, "1m", nowMs)) return { hit: false };
  const level = priceLevelFor(d, bar.time);
  if (level === null) return { hit: false };
  return barCrosses(level, closed[closed.length - 2].close, bar, al.direction)
    ? { hit: true, detail: `${d.symbol} crossed ${fmt(level)} · last ${fmt(bar.close)}` }
    : { hit: false };
}

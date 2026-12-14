import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { computeKeyLevels, type KeyLevelSources } from "./keylevels";
import type { Candle } from "@/lib/binance/types";
import type { KeyLevelsConfig } from "@/lib/store/chart-store";

const ALL: KeyLevelsConfig = {
  distance: 20,
  textSize: "Medium",
  lineWidth: "Small",
  alwaysShow: false,
  daily:     { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#1" },
  monday:    { range: true, mid: true, color: "#2" },
  weekly:    { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#3" },
  monthly:   { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#4" },
  quarterly: { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#5" },
  yearly:    { open: true, prevOpen: true, currHL: true, currMid: true, color: "#6" },
  fourHour:  { open: true, prevHL: true, prevMid: true, color: "#7" },
};

const START = Date.UTC(2025, 0, 1) / 1000;
// "Now": Monday 14-Dec-2026 13:59 UTC, mid-bar on every timeframe.
const NOW = Date.UTC(2026, 11, 14, 13, 59) / 1000;

/** Deterministic 1m series: a wandering price with distinct values. */
function minuteSeries(): Candle[] {
  const out: Candle[] = [];
  let p = 40000;
  let seed = 12345;
  for (let t = START; t <= NOW; t += 60) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const step = ((seed / 2147483648) - 0.5) * 40;
    const open = p;
    const close = p + step;
    out.push({ time: t, open, high: Math.max(open, close) + 3, low: Math.min(open, close) - 3, close, volume: 1 });
    p = close;
  }
  return out;
}

function resample(minutes: Candle[], floor: (t: number) => number): Candle[] {
  const out: Candle[] = [];
  for (const c of minutes) {
    const start = floor(c.time);
    const last = out[out.length - 1];
    if (!last || last.time !== start) out.push({ ...c, time: start });
    else {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    }
  }
  return out;
}

const fixed = (sec: number) => (t: number) => Math.floor(t / sec) * sec;
const month = (t: number) => {
  const d = new Date(t * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
};

const M1 = minuteSeries();
const TF: Record<string, number> = { "1m": 60, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 };
const series: Record<string, Candle[]> = {};
for (const [k, s] of Object.entries(TF)) series[k] = s === 60 ? M1 : resample(M1, fixed(s));
const monthly = resample(M1, month);

/** What the exchange would return for the fetches the hook makes. */
const sources: KeyLevelSources = {
  daily: series["1d"].slice(-20),
  fourHour: series["4h"].slice(-3),
  monthly: monthly.slice(-26),
};

const asMap = (levels: ReturnType<typeof computeKeyLevels>) =>
  Object.fromEntries(levels.map((l) => [l.label, l.price]));

describe("computeKeyLevels", () => {
  it("gives the same levels on every timeframe with the exchange's HTF candles", () => {
    // The truth: every level from the full 1m history, no sources needed.
    const truth = asMap(computeKeyLevels(M1, ALL, undefined, 60));
    expect(Object.keys(truth).length).toBe(32);
    for (const [tf, sec] of Object.entries(TF)) {
      const chart = series[tf].slice(-1000); // what the chart loads
      const got = asMap(computeKeyLevels(chart, ALL, sources, sec));
      for (const [label, price] of Object.entries(truth)) {
        expect(`${tf} ${label} ${got[label]}`).toBe(`${tf} ${label} ${price}`);
      }
    }
  });

  it("monthly open is the open of the month's first minute", () => {
    const mo = asMap(computeKeyLevels(series["1m"].slice(-1000), ALL, sources, 60)).MO;
    const first = M1.find((c) => c.time === Date.UTC(2026, 11, 1) / 1000)!;
    expect(mo).toBe(first.open);
  });

  it("without sources, 1m only sees its loaded window (the old bug)", () => {
    const mo1m = asMap(computeKeyLevels(series["1m"].slice(-1000), ALL, undefined, 60)).MO;
    const mo1d = asMap(computeKeyLevels(series["1d"].slice(-1000), ALL, undefined, 86400)).MO;
    expect(mo1m === mo1d).toBe(false);
  });

  it("keeps the current period live from the chart and rolls into a new one", () => {
    // Sources fetched before a new 4h bar opened; the chart has moved on.
    const stale: KeyLevelSources = { ...sources, fourHour: series["4h"].slice(-3, -1) };
    const chart = series["1m"].slice(-1000);
    const got = asMap(computeKeyLevels(chart, ALL, stale, 60));
    const truth = asMap(computeKeyLevels(M1, ALL, undefined, 60));
    expect(got["4hO"]).toBe(truth["4hO"]);
    expect(got.P4hH).toBe(truth.P4hH);
    expect(got.YH).toBe(truth.YH);
  });

  it("does not merge bars that straddle periods (1w chart)", () => {
    const weekly = resample(M1, (t) => {
      const day = Math.floor(t / 86400) * 86400;
      const dow = new Date(day * 1000).getUTCDay();
      return day - (dow === 0 ? 6 : dow - 1) * 86400;
    });
    const got = asMap(computeKeyLevels(weekly.slice(-1000), ALL, sources, 604800));
    const truth = asMap(computeKeyLevels(M1, ALL, undefined, 60));
    for (const k of ["MO", "PMO", "PMH", "PML", "QO", "YO", "PYO", "WO", "PWH", "PWL", "DO", "PDH"]) {
      expect(`${k} ${got[k]}`).toBe(`${k} ${truth[k]}`);
    }
  });
});

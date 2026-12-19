import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { computeKeyLevels, computeSessionLevels, type KeyLevelSources } from "./keylevels";
import type { Candle } from "@/lib/binance/types";
import { DEFAULT_KEY_LEVEL_SESSIONS, withKeyLevelDefaults, type KeyLevelsConfig, type KeyLevelSessions } from "@/lib/store/chart-store";

const ALL: KeyLevelsConfig = {
  distance: 20,
  textSize: "Medium",
  lineWidth: "Small",
  alwaysShow: false,
  daily:     { open: true, currHL: true, prevOpen: true, prevHL: true, prevMid: true, color: "#1" },
  monday:    { range: true, mid: true, color: "#2" },
  weekly:    { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#3" },
  monthly:   { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#4" },
  quarterly: { open: true, prevOpen: true, prevHL: true, prevMid: true, color: "#5" },
  yearly:    { open: true, prevOpen: true, currHL: true, currMid: true, color: "#6" },
  fourHour:  { open: true, prevHL: true, prevMid: true, color: "#7" },
  sessions: {
    asia:    { ...DEFAULT_KEY_LEVEL_SESSIONS.asia,    curr: false, prev: false },
    london:  { ...DEFAULT_KEY_LEVEL_SESSIONS.london,  curr: false, prev: false },
    newYork: { ...DEFAULT_KEY_LEVEL_SESSIONS.newYork, curr: false, prev: false },
  },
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
    expect(Object.keys(truth).length).toBe(34);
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

const SESS_ALL: KeyLevelSessions = {
  asia:    { ...DEFAULT_KEY_LEVEL_SESSIONS.asia,    curr: true, prev: true },
  london:  { ...DEFAULT_KEY_LEVEL_SESSIONS.london,  curr: true, prev: true },
  newYork: { ...DEFAULT_KEY_LEVEL_SESSIONS.newYork, curr: true, prev: true },
};

/** Brute force: high/low of M1 between two UTC instants [from, to). */
function range(from: number, to: number): { h: number; l: number } {
  let h = -Infinity;
  let l = Infinity;
  for (const c of M1) {
    if (c.time < from || c.time >= to) continue;
    if (c.high > h) h = c.high;
    if (c.low < l) l = c.low;
  }
  return { h, l };
}
const utc = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m) / 1000;

describe("session levels", () => {
  // NOW is Mon 14-Dec 13:59 UTC = 08:59 New York (EST, UTC-5).
  // Asia 20:00-03:00 NY = 01:00-08:00 UTC; London 03:00-08:00 NY = 08:00-13:00 UTC;
  // New York 08:00-16:00 NY = 13:00-21:00 UTC.
  const intraday = series["15m"].slice(-300);
  const truth = {
    AsiaH: range(utc(14, 1), utc(14, 8)).h, AsiaL: range(utc(14, 1), utc(14, 8)).l,
    PAsiaH: range(utc(13, 1), utc(13, 8)).h, PAsiaL: range(utc(13, 1), utc(13, 8)).l,
    LonH: range(utc(14, 8), utc(14, 13)).h, LonL: range(utc(14, 8), utc(14, 13)).l,
    PLonH: range(utc(13, 8), utc(13, 13)).h, PLonL: range(utc(13, 8), utc(13, 13)).l,
    // The New York session is running: 13:00 UTC to now.
    NYH: range(utc(14, 13), NOW + 60).h, NYL: range(utc(14, 13), NOW + 60).l,
    PNYH: range(utc(13, 13), utc(13, 21)).h, PNYL: range(utc(13, 13), utc(13, 21)).l,
  };

  it("match the 1m history on every timeframe up to 4h", () => {
    for (const [tf, sec] of Object.entries(TF)) {
      if (sec > 14400) continue;
      // Sources fetched a minute ago: the last 15m bar is still open, the chart has the rest.
      const got = asMap(computeSessionLevels(series[tf].slice(-1000), SESS_ALL, intraday, sec));
      for (const [k, v] of Object.entries(truth)) {
        expect(`${tf} ${k} ${got[k]}`).toBe(`${tf} ${k} ${v}`);
      }
    }
  });

  it("anchor each line at its session's start", () => {
    const lv = computeSessionLevels(M1.slice(-6000), SESS_ALL, intraday, 60);
    const at = Object.fromEntries(lv.map((l) => [l.label, l.startTime]));
    expect(at.AsiaH).toBe(utc(14, 1));
    expect(at.PLonL).toBe(utc(13, 8));
    expect(at.NYH).toBe(utc(14, 13));
  });

  it("follow daylight saving (New York in EDT)", () => {
    // 15-Jul-2026 is EDT (UTC-4): London 03:00 NY = 07:00 UTC.
    const t0 = Date.UTC(2026, 6, 13) / 1000;
    const bars: Candle[] = [];
    for (let t = t0; t < t0 + 3 * 86400; t += 900) {
      const p = t === Date.UTC(2026, 6, 15, 7) / 1000 ? 200 : t === Date.UTC(2026, 6, 15, 6, 45) / 1000 ? 300 : 100;
      bars.push({ time: t, open: 100, high: p, low: 90, close: 100, volume: 1 });
    }
    const got = asMap(computeSessionLevels(bars, SESS_ALL, bars, 900));
    expect(got.LonH).toBe(200); // 07:00 UTC is inside London
    expect(got.AsiaH).toBe(300); // 06:45 UTC = 02:45 NY is still Asia
  });

  it("an old saved config gets the session defaults", () => {
    const old = { ...ALL } as Partial<KeyLevelsConfig>;
    delete old.sessions;
    const cfg = withKeyLevelDefaults(old);
    expect(cfg.sessions.newYork.start).toBe("08:00");
    expect(cfg.sessions.newYork.curr).toBe(false);
    expect(cfg.daily.prevHL).toBe(true);
  });

  it("a config saved before today's H/L turns it on and the sessions off", () => {
    const { currHL: _drop, ...dailyOld } = ALL.daily;
    void _drop;
    const old = { ...ALL, daily: dailyOld, sessions: SESS_ALL } as unknown as Partial<KeyLevelsConfig>;
    const cfg = withKeyLevelDefaults(old);
    expect(cfg.daily.currHL).toBe(true);
    expect(cfg.sessions.asia.curr).toBe(false);
    expect(cfg.sessions.asia.prev).toBe(true); // only the default it replaced is switched off
    const again = withKeyLevelDefaults({ ...cfg, sessions: SESS_ALL });
    expect(again.sessions.london.curr).toBe(true); // a later choice is kept
  });

  it("draw nothing for a session with an invalid time", () => {
    const bad: KeyLevelSessions = { ...SESS_ALL, asia: { ...SESS_ALL.asia, start: "25:00" } };
    const got = asMap(computeSessionLevels(M1.slice(-1000), bad, intraday, 60));
    expect(got.AsiaH).toBe(undefined);
    expect(typeof got.LonH).toBe("number");
  });
});

describe("today's high and low", () => {
  it("run from 00:00 UTC to now on every timeframe up to 4h", () => {
    const from = Date.UTC(2026, 11, 14) / 1000;
    const r = range(from, NOW + 60);
    for (const [tf, sec] of Object.entries(TF)) {
      if (sec > 14400) continue;
      const lv = computeKeyLevels(series[tf].slice(-1000), ALL, sources, sec);
      const got = asMap(lv);
      expect(`${tf} ${got.DH} ${got.DL}`).toBe(`${tf} ${r.h} ${r.l}`);
      expect(lv.find((l) => l.label === "DH")!.startTime).toBe(from);
    }
  });
});

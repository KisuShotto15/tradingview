import type { Candle } from "@/lib/binance/types";
import type { KeyLevelsConfig } from "@/lib/store/chart-store";

/**
 * Key Levels indicator — produces a list of horizontal price levels for a chart
 * overlay (Daily/Weekly/Monthly/Quarterly/Yearly opens, previous H/L/Mid, Monday
 * range, 4H levels). Adapted from the Pine Script published by @gunebakan.
 *
 * Each emitted level has an absolute price, an anchor time (when its source
 * period began) and a short label.
 */

export interface KeyLevel {
  /** Price at which the horizontal line is drawn. */
  price: number;
  /** Anchor time (unix seconds) — the start of the period the level represents. */
  startTime: number;
  /** Short label rendered at the right edge of the line. */
  label: string;
  /** Fill color (CSS). */
  color: string;
  /** Tooltip when hovered (longer description). */
  tooltip: string;
}

interface PeriodAgg {
  open: number;
  high: number;
  low: number;
  close: number;
  startTime: number; // unix seconds at the start of the period
}

/** Floor a unix timestamp (seconds) to the start of its UTC day. */
function floorDay(ts: number): number {
  const d = new Date(ts * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000);
}

/** Floor to the start of the ISO week (Monday). */
function floorWeek(ts: number): number {
  const day = floorDay(ts);
  const d = new Date(day * 1000);
  const dow = d.getUTCDay(); // 0=Sun .. 6=Sat
  const back = dow === 0 ? 6 : dow - 1;
  return day - back * 86400;
}

function floorMonth(ts: number): number {
  const d = new Date(ts * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
}

function floorQuarter(ts: number): number {
  const d = new Date(ts * 1000);
  const q = Math.floor(d.getUTCMonth() / 3) * 3;
  return Math.floor(Date.UTC(d.getUTCFullYear(), q, 1) / 1000);
}

function floorYear(ts: number): number {
  const d = new Date(ts * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), 0, 1) / 1000);
}

function floor4H(ts: number): number {
  return Math.floor(ts / (4 * 3600)) * (4 * 3600);
}

interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Group bars by the given period-start function and produce sorted aggregates. */
function aggregate(bars: readonly Bar[], floor: (t: number) => number): PeriodAgg[] {
  const buckets = new Map<number, PeriodAgg>();
  for (const c of bars) {
    const start = floor(c.time);
    const prev = buckets.get(start);
    if (!prev) {
      buckets.set(start, { open: c.open, high: c.high, low: c.low, close: c.close, startTime: start });
    } else {
      if (c.high > prev.high) prev.high = c.high;
      if (c.low < prev.low) prev.low = c.low;
      prev.close = c.close;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.startTime - b.startTime);
}

const asBars = (aggs: readonly PeriodAgg[]): Bar[] =>
  aggs.map((a) => ({ time: a.startTime, open: a.open, high: a.high, low: a.low, close: a.close }));

/**
 * Higher-timeframe candles fetched from the exchange for the levels, so a
 * level does not depend on how much history the chart's own timeframe has
 * loaded. On 1m the chart holds ~16 hours, and the "monthly open" was the open
 * of the first loaded minute — a different price on every timeframe.
 */
export interface KeyLevelSources {
  /** Daily candles (00:00 UTC) — daily, weekly and Monday levels. */
  daily?: readonly Candle[];
  /** 4h candles — 4H levels. */
  fourHour?: readonly Candle[];
  /** Monthly candles — monthly, quarterly and yearly levels. */
  monthly?: readonly Candle[];
}

/**
 * Period buckets from the exchange's higher-timeframe candles, kept live with
 * the chart's own candles. Only chart bars that fit inside the period (their
 * length divides `unitSec`) are merged — a 3d or 1w bar straddles period edges
 * and would smear another period's range into this one. Without source
 * candles it falls back to the chart's candles alone.
 */
function buildBuckets(
  source: readonly Bar[] | undefined,
  chart: readonly Candle[],
  chartTfSec: number,
  floor: (t: number) => number,
  unitSec: number,
): PeriodAgg[] {
  if (!source || source.length === 0) return aggregate(chart, floor);
  const buckets = aggregate(source, floor);
  const canMerge = chartTfSec > 0 && chartTfSec <= unitSec && unitSec % chartTfSec === 0;
  if (!canMerge || buckets.length === 0) return buckets;
  const lastStart = buckets[buckets.length - 1].startTime;
  const byStart = new Map(buckets.map((b) => [b.startTime, b]));
  for (const c of chart) {
    const start = floor(c.time);
    if (start < lastStart) continue;
    const b = byStart.get(start);
    if (!b) {
      // A period the fetch has not seen yet (it began after the fetch): the
      // chart's first bar in it is its open.
      const nb = { open: c.open, high: c.high, low: c.low, close: c.close, startTime: start };
      byStart.set(start, nb);
      buckets.push(nb);
    } else {
      if (c.high > b.high) b.high = c.high;
      if (c.low < b.low) b.low = c.low;
      if (c.time >= b.startTime) b.close = c.close;
    }
  }
  return buckets.sort((a, b) => a.startTime - b.startTime);
}

/** Pull the current and previous bucket; safe with sparse data. */
function lastTwo(buckets: PeriodAgg[]): { curr: PeriodAgg | null; prev: PeriodAgg | null } {
  if (buckets.length === 0) return { curr: null, prev: null };
  return {
    curr: buckets[buckets.length - 1],
    prev: buckets.length > 1 ? buckets[buckets.length - 2] : null,
  };
}

/** The current week's Monday, from daily buckets. */
function findMonday(daily: PeriodAgg[], latestTime: number): PeriodAgg | null {
  const mondayStart = floorWeek(latestTime);
  return daily.find((d) => d.startTime === mondayStart) ?? null;
}

const DAY = 86400;

export function computeKeyLevels(
  candles: Candle[],
  cfg: KeyLevelsConfig,
  sources?: KeyLevelSources,
  /** Seconds per bar of the chart's timeframe (0 = unknown). */
  chartTfSec = 0,
): KeyLevel[] {
  if (candles.length === 0) return [];

  const tf = chartTfSec > 0 ? chartTfSec : inferTfSec(candles);
  const daily = buildBuckets(sources?.daily, candles, tf, floorDay, DAY);
  const monthly = buildBuckets(sources?.monthly, candles, tf, floorMonth, DAY);
  const fourH = buildBuckets(sources?.fourHour, candles, tf, floor4H, 4 * 3600);
  // Weeks are built from days (00:00 UTC, Monday start) and quarters and
  // years from months, so every venue's own weekly/monthly alignment is moot.
  const weekly = aggregate(asBars(daily), floorWeek);
  const quarterly = aggregate(asBars(monthly), floorQuarter);
  const yearly = aggregate(asBars(monthly), floorYear);
  const latest = Math.max(
    candles[candles.length - 1].time,
    daily.length ? daily[daily.length - 1].startTime : 0,
  );
  const monday = findMonday(daily, latest);

  const out: KeyLevel[] = [];

  // ── DAILY
  const d = lastTwo(daily);
  if (d.curr) {
    if (cfg.daily.open) {
      out.push({ price: d.curr.open, startTime: d.curr.startTime, label: "DO", color: cfg.daily.color, tooltip: "Daily Open" });
    }
  }
  if (d.prev) {
    if (cfg.daily.prevOpen) out.push({ price: d.prev.open, startTime: d.prev.startTime, label: "PDO", color: cfg.daily.color, tooltip: "Previous Daily Open" });
    if (cfg.daily.prevHL) {
      out.push({ price: d.prev.high, startTime: d.prev.startTime, label: "PDH", color: cfg.daily.color, tooltip: "Previous Daily High" });
      out.push({ price: d.prev.low,  startTime: d.prev.startTime, label: "PDL", color: cfg.daily.color, tooltip: "Previous Daily Low" });
    }
    if (cfg.daily.prevMid) {
      out.push({ price: (d.prev.high + d.prev.low) / 2, startTime: d.prev.startTime, label: "PDM", color: cfg.daily.color, tooltip: "Previous Day Mid" });
    }
  }

  // ── MONDAY RANGE
  if (monday) {
    if (cfg.monday.range) {
      out.push({ price: monday.high, startTime: monday.startTime, label: "MondayH", color: cfg.monday.color, tooltip: "Monday High" });
      out.push({ price: monday.low,  startTime: monday.startTime, label: "MondayL", color: cfg.monday.color, tooltip: "Monday Low" });
    }
    if (cfg.monday.mid) {
      out.push({ price: (monday.high + monday.low) / 2, startTime: monday.startTime, label: "MondayM", color: cfg.monday.color, tooltip: "Monday Mid" });
    }
  }

  // ── WEEKLY
  const w = lastTwo(weekly);
  if (w.curr && cfg.weekly.open) {
    out.push({ price: w.curr.open, startTime: w.curr.startTime, label: "WO", color: cfg.weekly.color, tooltip: "Weekly Open" });
  }
  if (w.prev) {
    if (cfg.weekly.prevOpen) out.push({ price: w.prev.open, startTime: w.prev.startTime, label: "PWO", color: cfg.weekly.color, tooltip: "Previous Weekly Open" });
    if (cfg.weekly.prevHL) {
      out.push({ price: w.prev.high, startTime: w.prev.startTime, label: "PWH", color: cfg.weekly.color, tooltip: "Previous Weekly High" });
      out.push({ price: w.prev.low,  startTime: w.prev.startTime, label: "PWL", color: cfg.weekly.color, tooltip: "Previous Weekly Low" });
    }
    if (cfg.weekly.prevMid) {
      out.push({ price: (w.prev.high + w.prev.low) / 2, startTime: w.prev.startTime, label: "PWM", color: cfg.weekly.color, tooltip: "Previous Weekly Mid" });
    }
  }

  // ── MONTHLY
  const m = lastTwo(monthly);
  if (m.curr && cfg.monthly.open) {
    out.push({ price: m.curr.open, startTime: m.curr.startTime, label: "MO", color: cfg.monthly.color, tooltip: "Monthly Open" });
  }
  if (m.prev) {
    if (cfg.monthly.prevOpen) out.push({ price: m.prev.open, startTime: m.prev.startTime, label: "PMO", color: cfg.monthly.color, tooltip: "Previous Monthly Open" });
    if (cfg.monthly.prevHL) {
      out.push({ price: m.prev.high, startTime: m.prev.startTime, label: "PMH", color: cfg.monthly.color, tooltip: "Previous Monthly High" });
      out.push({ price: m.prev.low,  startTime: m.prev.startTime, label: "PML", color: cfg.monthly.color, tooltip: "Previous Monthly Low" });
    }
    if (cfg.monthly.prevMid) {
      out.push({ price: (m.prev.high + m.prev.low) / 2, startTime: m.prev.startTime, label: "PMM", color: cfg.monthly.color, tooltip: "Previous Monthly Mid" });
    }
  }

  // ── QUARTERLY
  const q = lastTwo(quarterly);
  if (q.curr && cfg.quarterly.open) {
    out.push({ price: q.curr.open, startTime: q.curr.startTime, label: "QO", color: cfg.quarterly.color, tooltip: "Quarterly Open" });
  }
  if (q.prev) {
    if (cfg.quarterly.prevOpen) out.push({ price: q.prev.open, startTime: q.prev.startTime, label: "PQO", color: cfg.quarterly.color, tooltip: "Previous Quarterly Open" });
    if (cfg.quarterly.prevHL) {
      out.push({ price: q.prev.high, startTime: q.prev.startTime, label: "PQH", color: cfg.quarterly.color, tooltip: "Previous Quarterly High" });
      out.push({ price: q.prev.low,  startTime: q.prev.startTime, label: "PQL", color: cfg.quarterly.color, tooltip: "Previous Quarterly Low" });
    }
    if (cfg.quarterly.prevMid) {
      out.push({ price: (q.prev.high + q.prev.low) / 2, startTime: q.prev.startTime, label: "PQM", color: cfg.quarterly.color, tooltip: "Previous Quarterly Mid" });
    }
  }

  // ── YEARLY
  const y = lastTwo(yearly);
  if (y.curr) {
    if (cfg.yearly.open)   out.push({ price: y.curr.open, startTime: y.curr.startTime, label: "YO", color: cfg.yearly.color, tooltip: "Yearly Open" });
    if (cfg.yearly.currHL) {
      out.push({ price: y.curr.high, startTime: y.curr.startTime, label: "YH", color: cfg.yearly.color, tooltip: "Current Year High" });
      out.push({ price: y.curr.low,  startTime: y.curr.startTime, label: "YL", color: cfg.yearly.color, tooltip: "Current Year Low" });
    }
    if (cfg.yearly.currMid) {
      out.push({ price: (y.curr.high + y.curr.low) / 2, startTime: y.curr.startTime, label: "YM", color: cfg.yearly.color, tooltip: "Current Year Mid" });
    }
  }
  if (y.prev && cfg.yearly.prevOpen) {
    out.push({ price: y.prev.open, startTime: y.prev.startTime, label: "PYO", color: cfg.yearly.color, tooltip: "Previous Yearly Open" });
  }

  // ── 4H
  const fh = lastTwo(fourH);
  if (fh.curr && cfg.fourHour.open) {
    out.push({ price: fh.curr.open, startTime: fh.curr.startTime, label: "4hO", color: cfg.fourHour.color, tooltip: "4H Open" });
  }
  if (fh.prev) {
    if (cfg.fourHour.prevHL) {
      out.push({ price: fh.prev.high, startTime: fh.prev.startTime, label: "P4hH", color: cfg.fourHour.color, tooltip: "Previous 4H High" });
      out.push({ price: fh.prev.low,  startTime: fh.prev.startTime, label: "P4hL", color: cfg.fourHour.color, tooltip: "Previous 4H Low" });
    }
    if (cfg.fourHour.prevMid) {
      out.push({ price: (fh.prev.high + fh.prev.low) / 2, startTime: fh.prev.startTime, label: "P4hM", color: cfg.fourHour.color, tooltip: "Previous 4H Mid" });
    }
  }

  return out;
}

/** Smallest positive gap between the last few bars, as a stand-in timeframe. */
function inferTfSec(candles: readonly Candle[]): number {
  let best = 0;
  for (let i = Math.max(1, candles.length - 20); i < candles.length; i++) {
    const g = candles[i].time - candles[i - 1].time;
    if (g > 0 && (best === 0 || g < best)) best = g;
  }
  return best;
}

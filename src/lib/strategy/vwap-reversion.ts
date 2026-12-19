/**
 * Mechanical backtest of the VWAP reversion setup (the user's rules, December 2026).
 *
 * Pure and deterministic: the same 1-minute data gives the same trades, in Node
 * (scripts/vwap-backtest.ts, which writes the report Charts loads) or anywhere else.
 * Everything is decided on CLOSED 5-minute bars; the 1-minute bars inside each
 * 5-minute bar are only used to tell which of stop and target was touched first.
 *
 * Long (short is the mirror):
 * - Episode: RSI(6) closes below 30. While it lasts, track the lowest RSI, the
 *   lowest low (the leg low) and the deepest VWAP band the lows reached.
 * - Re-entry: the first close with RSI(6) back at or above 30. Valid when the
 *   lowest RSI was below 15 and the lows reached band -2 or -3.
 * - Stochastic RSI (14, 14, 3, 3, TradingView's default, as in the journal):
 *   %K crosses above %D on the re-entry bar or up to 3 bars before or after it.
 *   The signal bar is the later of the two.
 * - Confirmation: the 2 bars after the signal close above the band the lows had
 *   lost (-3 or -2). Entry at the close of the second one, as a market order.
 * - Stop: one tick under the leg low. If that is more than 0.5 % away, the stop
 *   is cut to 0.5 % and the target is a fixed 2R.
 * - Exit ("dynamic"): the target is the next level above the entry among
 *   band -2, band -1 and the VWAP. A close above the target moves the target up
 *   one level; a candle that touches the target but closes below it exits at
 *   that close; once a level has been broken, a close back below it exits. The
 *   VWAP is the last level and is taken with a resting limit order.
 *   Fixed comparisons: "band1" (limit at band -1) and "vwap" (limit at the VWAP),
 *   both priced when the trade is opened.
 * - Entries only from 1 h before the New York cash open to 00:00 UTC, no
 *   Saturdays, Sundays only from 18:00 New York. A trade still open at 00:00 UTC
 *   carries on to its normal exit, with the entry day's last VWAP and bands as
 *   its levels (closeAtDayEnd brings back the old close at the 23:55 bar).
 * - Risk rules from the journal: 2 % of current equity, -6 % a day, -8 % a week
 *   (New York day and week), 5 trades a day, 15 minutes after a loss, 3 losses
 *   in a row end the day, one position at a time. 51x isolated.
 */

export interface M1 {
  /** Unix seconds, ascending, one per minute (gaps allowed). */
  t: Int32Array | number[];
  o: Float64Array | number[];
  h: Float64Array | number[];
  l: Float64Array | number[];
  c: Float64Array | number[];
  v: Float64Array | number[];
  length: number;
}

export interface Bar5 {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** Index range [from, to) of this bar's minutes in the M1 arrays. */
  m0: number;
  m1: number;
}

export type Side = "long" | "short";
export type ExitMode = "dynamic" | "band1" | "vwap";
/**
 * How the entry is confirmed after the RSI re-entry and the stochastic cross:
 * - "first_close": the first 5m bar from the signal on that closes back over
 *   the band the leg reached (his rule since 16-dic-2026).
 * - "confirm2": two bars after the signal, both closing over that band.
 */
export type EntryRule = "first_close" | "confirm2";
export type ExitReason =
  | "stop"
  /** The stop, after it was moved past break even. */
  | "breakeven"
  | "target"
  | "reject"
  | "lost_level"
  | "above_vwap"
  /** Momentum: bars in a row reached the next band ahead and closed short of it. */
  | "band_reject"
  /** Closed at the time limit. */
  | "time_limit"
  | "day_end"
  | "data_end";

export interface Params {
  rsiLen: number;
  rsiExtreme: number; // 15 (long) / 100-15 (short)
  rsiReentry: number; // 30 / 70
  stochRsiLen: number;
  stochLen: number;
  stochK: number;
  stochD: number;
  crossWindow: number; // bars either side of the re-entry
  confirmBars: number;
  entryRule: EntryRule;
  /** first_close: bars to wait for that close before the signal is dropped. */
  maxWaitBars: number;
  /** Widest stop as a share of the price (0 = no limit). */
  maxStopPct: number;
  /** Widest stop in ATR(14) of the 5-minute bars (0 = no limit). */
  maxStopAtr: number;
  /** A stop past those limits: "skip" the trade, or "cut" the stop to maxStopPct with a fixed target. */
  wideStop: "skip" | "cut";
  /**
   * Pick the leverage per trade so the liquidation sits at least twice the
   * stop's distance away, up to `leverage`. Off: always `leverage`.
   */
  autoLeverage: boolean;
  /** A tighter swing stop is widened to this distance (0.003). */
  minStopPct: number;
  /** Extra room past the swing for the stop, as a share of the price (0.001 = 0.1 %). */
  stopBufferPct: number;
  /** Once price has gone this many R in favour, the stop moves past break even (0 = never). */
  beAtR: number;
  /** How far past the entry that stop goes, as a share of the price: the entry fee. */
  beOffsetPct: number;
  /**
   * Entry only while the close sits in the first part of the gap between two
   * bands (from the band below a long, the band above a short), as a share of
   * the gap (0.25 = the first quarter; 0 = no filter).
   */
  maxEntryBandFrac: number;
  /**
   * Stopping volume: a 5m bar from the leg's start to the entry whose volume is
   * among the `stopVolumeTop` largest of its UTC day so far ("day") or of the
   * last 48 hours ("48h"). "off": not required.
   */
  stopVolume: "off" | "day" | "48h";
  stopVolumeTop: number;
  /** false: the stochastic cross is not needed; the RSI re-entry is the signal. */
  requireCross: boolean;
  /** Close a trade still open at 00:00 UTC at the 23:55 bar's close (the first rules did). */
  closeAtDayEnd: boolean;
  /**
   * After 00:00 UTC the VWAP restarts. "frozen": the trade keeps the entry day's
   * last VWAP and bands as its levels; "live": it follows the new day's.
   */
  levelsAfterDayEnd: "frozen" | "live";
  /**
   * Momentum entry, where the price against the VWAP outranks RSI and the stochastic:
   * a 5-minute bar that jumps a whole band (low under one band, close past the next,
   * e.g. under -2 and closing over -1), or that opens under the VWAP and closes over it
   * with a body of at least `impulseBodyAtr` ATR(14). Short is the mirror.
   * "off": reversion only; "add": both; "only": momentum only.
   */
  impulse: "off" | "add" | "only";
  impulseBodyAtr: number;
  /** Stop past the highest high (short) / lowest low (long) of the last N bars up to the entry (0 = the setup's own extreme). */
  stopSwingBars: number;
  /** Which entries use `stopSwingBars`: momentum only, or all. */
  stopSwingFor: "momentum" | "all";
  /** Highest band line (in the trade's direction, -3..3) a band jump may close past: -1 = only from the outer bands toward the VWAP, 2 = any zone, also away from the VWAP. */
  bandJumpMaxBand: number;
  /** Reversion entries need the leg to reach at least this band (2 or 3). */
  minDepth: number;
  /** Minimum reward to risk at entry (0 = off). */
  minRR: number;
  /** Below it: "skip" the trade, or "extend" the first target to the first level at least that far (or a fixed target at that R). */
  minRRAction: "skip" | "extend";
  /** Time limit on an open trade: "off", N bars after entry ("bars"), or the next HH:00 UTC ("utc"). */
  holdLimit: "off" | "bars" | "utc";
  holdBars: number;
  holdUtcHour: number;
  /** At the limit: close at market, or move the stop to a break even that covers both fees and slippage. */
  holdAction: "close" | "be";
  /** For a momentum entry, bars back (including itself) searched for stopping volume. */
  impulseVolBars: number;
  /**
   * Target at the day's high or low instead of a fixed 2R: "today" = the UTC day's high (long) or low (short)
   * so far, "prev" = the previous UTC day's, "days" = the nearest of today's and the last `hlDays` days'.
   */
  hlTarget: "off" | "today" | "prev" | "days";
  hlDays: number;
  /** "nearest": the closest level past the entry (minRR may skip it); "valid": the closest one at least minRR away. */
  hlPick: "nearest" | "valid";
  /** No level past the entry: skip the trade, keep the fixed 2R, or no target (stop and break even only). */
  hlNone: "skip" | "2R" | "none";
  /** Which trades use it: those that would get the fixed 2R, or every momentum entry. */
  hlFor: "fixed" | "momentum";
  /** Limit this fraction of the price before the level, so a touch that stops just short still fills. */
  hlFront: number;
  /** Momentum exit once a close comes back inside band N after a close past it in favour (0 = off). */
  exitBackBand: number;
  /** Momentum exit on a close back on the other side of the VWAP. */
  exitVwapBack: boolean;
  /** Momentum stop just past the VWAP when the VWAP sits between the entry and the swing stop. */
  stopAtVwap: boolean;
  /** Skip a VWAP break whose close stops this close to band 1 without passing it, in SD (0 = off, 1 = every close short of band 1). */
  vwapBreakNear: number;
  /** A band jump needs the bar to open before the first band line it passes, not only its wick. */
  bandJumpOpen: boolean;
  /** No entry if one of the last N bars had a body against the trade of at least impulseBodyAtr ATR (0 = off). */
  noAgainstBars: number;
  /** Momentum: after N bars in a row reach the first band ahead and close short of it, act (0 = off). */
  rejectBand1: number;
  rejectAction: "be" | "close";
  /** Momentum exit when the RSI comes back from an extreme it passed (0 = off; e.g. 15 for <15/>85). */
  impExitRsi: number;
  /** Entry hours: "ny" from 1 h before the NY open, "london" from 07:00 UTC, "all" the whole day; all end at 00:00 UTC except "all". */
  entryWindow: "ny" | "london" | "all";
  /**
   * AMD (low sweep and reclaim): a structure low (pivot of `amdPivot` bars each side) under the
   * VWAP is traded through and a 5-minute bar closes back over it within `amdWait` bars. Entry at
   * that close, stop past the sweep's extreme, exits like the reversion. Shorts are the mirror.
   */
  amd: boolean;
  amdPivot: number;
  amdWait: number;
  /** How long a structure low stays live, in bars. */
  amdMaxAge: number;
  /** Require stopping volume between the structure low and the reclaim. */
  amdNeedVol: boolean;
  /** Structure low must sit on the far side of the VWAP (under it for longs). */
  amdVwapSide: boolean;
  /** Minimum R:R to the first target for AMD entries (-1 = same as minRR). */
  amdMinRR: number;
  /** Drop the indicator-based reversion entry. */
  reversionOff: boolean;
  /**
   * Range fade at the previous UTC day's high/low: price trades past it and a 5-minute bar closes
   * back inside; short at that close under the high (long over the low), stop past the day's extreme
   * since the break, target the VWAP. Once per side per day.
   */
  pdr: boolean;
  /** Only on range days: Kaufman efficiency of the 10 daily closes up to the day before under 0.3. */
  pdrRangeOnly: boolean;
  pdrNeedVol: boolean;
  /** Minimum R:R for these entries (-1 = same as minRR). */
  pdrMinRR: number;
  /** Which fade: "sweep" (traded past the level, closed back inside), "near" (came close without taking it and rejected), or both. */
  pdrMode: "sweep" | "near" | "both" | "breakout";
  /** "breakout" mode: long on the first 5-minute close over the previous day's high (short under the low), with the momentum stop and exits. */
  /** "Near": the bar's high (low) within this many ATR(14) of the level, without passing it. */
  pdrNearAtr: number;
  /** "Near" stop: past the rejection bar's extreme, or past the level itself. */
  pdrNearStop: "bar" | "level";
  /** Breakout acceleration: the breaking bar's body, the trade's way, at least this many ATR(14) (0 = off). */
  pdbBodyAtr: number;
  /** Reversion confirmation: the close must be back past this band at most (e.g. 2: a leg to band 3 still needs a close past band 2; 0 = the deepest band reached). */
  confirmBand: number;
  /** AMD and PDH/PDL sweep: the reclaim close must sit at least this many ATR(14) back past the level (0 = any close back). */
  reclaimAtr: number;
  clippedTargetR: number; // 2
  tick: number;
  takerFee: number;
  makerFee: number;
  slippage: number;
  leverage: number;
  maintMargin: number;
  startEquity: number;
  riskPct: number;
  dailyLossPct: number;
  weeklyLossPct: number;
  maxTradesPerDay: number;
  pauseAfterLossSec: number;
  maxConsecLosses: number;
  divergenceLookback: number; // bars
  exitMode: ExitMode;
  /** Only take trades with an RSI divergence. */
  requireDivergence: boolean;
  /** Apply the journal's risk gates (otherwise every signal is taken). */
  riskGates: boolean;
}

export const DEFAULT_PARAMS: Params = {
  rsiLen: 6,
  rsiExtreme: 15,
  rsiReentry: 30,
  stochRsiLen: 14,
  stochLen: 14,
  stochK: 3,
  stochD: 3,
  crossWindow: 3,
  confirmBars: 2,
  entryRule: "first_close",
  maxWaitBars: 6,
  maxStopPct: 0,
  maxStopAtr: 0,
  wideStop: "skip",
  autoLeverage: true,
  minStopPct: 0.003,
  stopBufferPct: 0.001,
  beAtR: 1,
  beOffsetPct: 0.0006,
  maxEntryBandFrac: 0,
  stopVolume: "48h",
  stopVolumeTop: 3,
  requireCross: true,
  closeAtDayEnd: false,
  levelsAfterDayEnd: "frozen",
  impulse: "add",
  impulseBodyAtr: 1.5,
  stopSwingBars: 8,
  stopSwingFor: "momentum",
  bandJumpMaxBand: 2,
  minDepth: 2,
  minRR: 0,
  minRRAction: "skip",
  holdLimit: "off",
  holdBars: 48,
  holdUtcHour: 4,
  holdAction: "close",
  impulseVolBars: 12,
  hlTarget: "off",
  hlDays: 1,
  hlPick: "nearest",
  hlNone: "2R",
  hlFor: "fixed",
  hlFront: 0,
  exitBackBand: 0,
  exitVwapBack: false,
  stopAtVwap: false,
  vwapBreakNear: 0,
  bandJumpOpen: false,
  noAgainstBars: 0,
  rejectBand1: 0,
  rejectAction: "be",
  impExitRsi: 0,
  entryWindow: "ny",
  amd: false,
  amdPivot: 6,
  amdWait: 6,
  amdMaxAge: 288,
  amdNeedVol: false,
  amdVwapSide: true,
  amdMinRR: -1,
  reversionOff: false,
  pdr: false,
  pdrRangeOnly: true,
  pdrNeedVol: false,
  pdrMinRR: -1,
  pdrMode: "sweep",
  pdrNearAtr: 0.25,
  pdrNearStop: "bar",
  pdbBodyAtr: 0,
  confirmBand: 0,
  reclaimAtr: 0,
  clippedTargetR: 2,
  tick: 0.1,
  // Bitget USDT-M futures, base tier.
  takerFee: 0.0006,
  makerFee: 0.0002,
  slippage: 0.0001,
  // Upper limit; with autoLeverage a wide stop gets less.
  leverage: 51,
  maintMargin: 0.004,
  startEquity: 400,
  riskPct: 0.02,
  dailyLossPct: 0.06,
  weeklyLossPct: 0.08,
  maxTradesPerDay: 5,
  pauseAfterLossSec: 15 * 60,
  maxConsecLosses: 3,
  divergenceLookback: 48,
  exitMode: "dynamic",
  requireDivergence: false,
  riskGates: true,
};

export interface Trade {
  id: number;
  side: Side;
  /** Unix seconds of the signal's key bars (bar open times). */
  episodeStart: number;
  extremeTime: number;
  reentryTime: number;
  crossTime: number;
  signalTime: number;
  /** Open time of the bar whose close is the entry. */
  entryBar: number;
  /** The instant of the entry: that bar's close (entryBar + 300). */
  entryTime: number;
  entry: number;
  stop: number;
  stopCut: boolean;
  /** The swing stop was closer than minStopPct and was widened to it. */
  stopFloor: boolean;
  /** When the stop was moved past break even (0 = it never was). */
  beTime: number;
  /** The bar with the stopping volume (bar open, unix seconds), when the rule asks for one. */
  stopVolTime?: number;
  /** The entry close's place in the gap between two bands, from the band behind it (0 to 1). */
  bandFrac?: number;
  /** How it entered: reversion from a band extreme, or momentum through the VWAP or a band. */
  entryKind?: "reversion" | "vwap_break" | "band_jump" | "amd" | "pdr" | "pdn" | "pdb";
  /** AMD only: the structure low (high for shorts) that was swept and taken back, and its bar. */
  structPrice?: number;
  structTime?: number;
  /** Reversion: the band the confirming close had to get back past. */
  confirmBand?: number;
  /** When the signal came from another exchange's chart: that chart's close at the entry bar. */
  signalClose?: number;
  /** Price the first target sat at when the trade was opened. */
  target0: number;
  targetLevel0: string;
  /**
   * Where the chart's box ends: the first time price reached the first target
   * or the plan's stop, or the exit if that came later (looked at up to 4 h).
   */
  boxEnd?: number;
  /** What ended the box: the plan's first target or stop, or neither within 4 h. */
  boxHit?: "target" | "stop" | "";
  exitTime: number;
  exit: number;
  reason: ExitReason;
  /** Highest level the trade got past (dynamic exit), e.g. "-1". */
  reached: string;
  minRsi: number;
  rsiAtReentry: number;
  depth: 0 | 1 | 2 | 3;
  divergence: boolean;
  bandsWidthPct: number;
  sigmaAtEntry: number;
  stopPct: number;
  size: number;
  notional: number;
  leverageUsed: number;
  /** The leverage set on the exchange for this trade (isolated). */
  leverageSet: number;
  levCapped: boolean;
  liq: number;
  riskUsd: number;
  fees: number;
  funding: number;
  pnl: number;
  r: number;
  grossR: number;
  mfeR: number;
  maeR: number;
  equityAfter: number;
  nyHour: number;
  nyWeekday: number; // 0 = Sunday
}

export interface Skipped {
  time: number;
  side: Side;
  why: string;
}

export interface RunResult {
  trades: Trade[];
  skipped: Skipped[];
  signals: number;
}

// ---------------------------------------------------------------- time helpers

const NY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour12: false,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const offCache = new Map<number, number>();

/** Minutes to add to UTC to get New York time (-240 or -300). Cached per hour. */
export function nyOffsetMin(timeSec: number): number {
  const b = Math.floor(timeSec / 3600);
  const hit = offCache.get(b);
  if (hit !== undefined) return hit;
  const p = Object.fromEntries(NY_FMT.formatToParts(new Date(b * 3600 * 1000)).map((x) => [x.type, x.value]));
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) / 1000;
  const off = Math.round((local - b * 3600) / 60);
  offCache.set(b, off);
  return off;
}

export interface NyClock {
  day: number; // days since epoch, New York date
  minutes: number; // minutes past New York midnight
  weekday: number; // 0 = Sunday
}

export function nyClock(timeSec: number): NyClock {
  const local = timeSec + nyOffsetMin(timeSec) * 60;
  const day = Math.floor(local / 86400);
  return { day, minutes: Math.floor((local - day * 86400) / 60), weekday: (((day + 4) % 7) + 7) % 7 };
}

/**
 * Entries allowed at `timeSec`: 1 h before the NY open to 00:00 UTC ("ny"), from 07:00 UTC ("london")
 * or the whole day ("all"); never on the weekend except Sunday from 18:00 NY.
 */
export function inWindow(timeSec: number, mode: "ny" | "london" | "all" = "ny"): boolean {
  const ny = nyClock(timeSec);
  const utcMin = Math.floor((((timeSec % 86400) + 86400) % 86400) / 60);
  if (mode === "ny" && utcMin < 510 - nyOffsetMin(timeSec)) return false;
  if (mode === "london" && utcMin < 420) return false;
  if (ny.weekday === 6) return false;
  if (ny.weekday === 0 && ny.minutes < 18 * 60) return false;
  return true;
}

// ---------------------------------------------------------------- data shaping

export function toBars5(m: M1): Bar5[] {
  const out: Bar5[] = [];
  let cur: Bar5 | null = null;
  for (let i = 0; i < m.length; i++) {
    const t5 = Math.floor(m.t[i] / 300) * 300;
    if (!cur || cur.t !== t5) {
      if (cur) out.push(cur);
      cur = { t: t5, o: m.o[i], h: m.h[i], l: m.l[i], c: m.c[i], v: m.v[i], m0: i, m1: i + 1 };
    } else {
      if (m.h[i] > cur.h) cur.h = m.h[i];
      if (m.l[i] < cur.l) cur.l = m.l[i];
      cur.c = m.c[i];
      cur.v += m.v[i];
      cur.m1 = i + 1;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- indicators

/** Wilder RSI on closes, seeded with a simple average (same as the journal). NaN until ready. */
export function rsiArr(c: ArrayLike<number>, len: number): Float64Array {
  const out = new Float64Array(c.length).fill(NaN);
  if (c.length <= len) return out;
  let g = 0;
  let l = 0;
  for (let i = 1; i <= len; i++) {
    const d = c[i] - c[i - 1];
    if (d >= 0) g += d;
    else l -= d;
  }
  g /= len;
  l /= len;
  out[len] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = len + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (len - 1) + (d > 0 ? d : 0)) / len;
    l = (l * (len - 1) + (d < 0 ? -d : 0)) / len;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

function smaArr(x: Float64Array, len: number): Float64Array {
  // Summed afresh per bar (as the journal does): a running sum leaves float
  // residue that turns two flat zero lines into a phantom crossing.
  const out = new Float64Array(x.length).fill(NaN);
  outer: for (let i = len - 1; i < x.length; i++) {
    let s = 0;
    for (let j = i - len + 1; j <= i; j++) {
      if (Number.isNaN(x[j])) continue outer;
      s += x[j];
    }
    out[i] = s / len;
  }
  return out;
}

/** Stochastic RSI with K and D as simple averages (TradingView's default, as the journal computes it). */
export function stochRsiArr(c: ArrayLike<number>, rsiLen: number, stochLen: number, k: number, d: number) {
  const r = rsiArr(c, rsiLen);
  const raw = new Float64Array(c.length).fill(NaN);
  for (let i = rsiLen + stochLen - 1; i < c.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i - stochLen + 1; j <= i; j++) {
      if (r[j] < lo) lo = r[j];
      if (r[j] > hi) hi = r[j];
    }
    raw[i] = hi === lo ? 0 : ((r[i] - lo) / (hi - lo)) * 100;
  }
  const K = smaArr(raw, k);
  return { k: K, d: smaArr(K, d) };
}

/** VWAP and volume-weighted SD, anchored at 00:00 UTC (typical price, same as Charts and the journal). */
/** Wilder's ATR of the 5-minute bars (NaN until it has `len` bars). */
export function atrArr(b: Bar5[], len: number): Float64Array {
  const out = new Float64Array(b.length).fill(NaN);
  let a = 0;
  for (let i = 0; i < b.length; i++) {
    const tr = i ? Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)) : b[i].h - b[i].l;
    if (i < len) {
      a += tr;
      if (i === len - 1) out[i] = a /= len;
    } else out[i] = a = (a * (len - 1) + tr) / len;
  }
  return out;
}

/**
 * 1 where a bar's volume is among the `top` largest of its window, counting only
 * bars up to it: its UTC day so far, or the last 48 hours (576 five-minute bars).
 */
export function bigVolumeArr(b: Bar5[], mode: "day" | "48h", top: number): Uint8Array {
  const out = new Uint8Array(b.length);
  const span = 576;
  let dayStart = 0;
  for (let i = 0; i < b.length; i++) {
    if (mode === "day" && (i === 0 || Math.floor(b[i].t / 86400) !== Math.floor(b[i - 1].t / 86400))) dayStart = i;
    const from = mode === "day" ? dayStart : Math.max(0, i - span + 1);
    let bigger = 0;
    for (let j = from; j < i && bigger < top; j++) if (b[j].v > b[i].v) bigger++;
    out[i] = bigger < top ? 1 : 0;
  }
  return out;
}

export function vwapArr(b: Bar5[]) {
  const vwap = new Float64Array(b.length);
  const sd = new Float64Array(b.length);
  let day = -1;
  let pv = 0;
  let pv2 = 0;
  let vol = 0;
  for (let i = 0; i < b.length; i++) {
    const d = Math.floor(b[i].t / 86400);
    if (d !== day) {
      day = d;
      pv = pv2 = vol = 0;
    }
    const tp = (b[i].h + b[i].l + b[i].c) / 3;
    pv += tp * b[i].v;
    pv2 += tp * tp * b[i].v;
    vol += b[i].v;
    const vw = vol > 0 ? pv / vol : tp;
    vwap[i] = vw;
    sd[i] = vol > 0 ? Math.sqrt(Math.max(0, pv2 / vol - vw * vw)) : 0;
  }
  return { vwap, sd };
}

// ---------------------------------------------------------------- the run

interface Episode {
  start: number;
  minRsi: number;
  extremeIdx: number;
  extreme: number; // leg low (long) or high (short)
  extremeBar: number;
  depth: number;
}

interface Candidate {
  side: Side;
  ep: Episode;
  reentryIdx: number;
  rsiAtReentry: number;
  crossIdx: number; // -1 while waiting
  divergence: boolean;
  kind?: "vwap_break" | "band_jump" | "amd" | "pdr" | "pdn" | "pdb";
}

const LEVEL_NAMES = ["-2", "-1", "VWAP"];

/**
 * Prices to trade at when the signal comes from another exchange's chart: that exchange's
 * 1-minute data and its 5-minute bars, one per signal bar and at the same time.
 */
export interface ExecData {
  m: M1;
  bars: Bar5[];
}

/** The execution venue's bars lined up with the signal bars; a missing bar repeats the last close with no minutes. */
export function alignBars(signal: Bar5[], exec: Bar5[]): Bar5[] {
  const at = new Map<number, Bar5>();
  for (const b of exec) at.set(b.t, b);
  const out: Bar5[] = [];
  let prev: Bar5 | null = null;
  for (const s of signal) {
    const b = at.get(s.t);
    if (b) prev = b;
    const c = prev ? prev.c : s.c;
    const m0 = prev ? prev.m1 : 0;
    out.push(b ?? { t: s.t, o: c, h: c, l: c, c, v: 0, m0, m1: m0 });
  }
  return out;
}

export function runBacktest(m: M1, bars: Bar5[], funding: [number, number][], params: Partial<Params> = {}, exec: ExecData | null = null): RunResult {
  const P: Params = { ...DEFAULT_PARAMS, ...params };
  const n = bars.length;
  const closes = new Float64Array(n);
  for (let i = 0; i < n; i++) closes[i] = bars[i].c;
  const rsi = rsiArr(closes, P.rsiLen);
  const st = stochRsiArr(closes, P.stochRsiLen, P.stochLen, P.stochK, P.stochD);
  const { vwap, sd } = vwapArr(bars);
  const atr = atrArr(bars, 14);
  const bigVol = P.stopVolume === "off" ? null : bigVolumeArr(bars, P.stopVolume, P.stopVolumeTop);
  const fundT = funding.map((f) => Math.floor(f[0] / 1000));
  const hl = P.hlTarget === "off" ? null : dayLevels(bars);
  const dl = P.pdr ? (hl ?? dayLevels(bars)) : null;
  // Range days for the previous-day fade: efficiency of the last 10 daily closes before the day.
  const rangeDay = new Set<number>();
  if (dl) {
    const closeOf = new Map<number, number>();
    for (const b of bars) closeOf.set(Math.floor(b.t / 86400), b.c);
    const ds = [...closeOf.keys()].sort((a, b) => a - b);
    const cl = ds.map((d) => closeOf.get(d)!);
    for (let k = 11; k < ds.length; k++) {
      let path = 0;
      for (let j = k - 10; j <= k - 1; j++) path += Math.abs(cl[j] - cl[j - 1]);
      const er = path > 0 ? Math.abs(cl[k - 1] - cl[k - 11]) / path : 0;
      if (er < 0.3) rangeDay.add(ds[k]);
    }
  }
  const pd = { day: -1, upExt: NaN, dnExt: NaN, upStart: -1, dnStart: -1, upDone: false, dnDone: false, upNear: false, dnNear: false };

  const EPS = 1e-6;
  const crossUp = (i: number) =>
    i > 0 && st.k[i - 1] - st.d[i - 1] <= EPS && st.k[i] - st.d[i] > EPS;
  const crossDn = (i: number) =>
    i > 0 && st.d[i - 1] - st.k[i - 1] <= EPS && st.d[i] - st.k[i] > EPS;
  const depthLong = (i: number) =>
    bars[i].l <= vwap[i] - 3 * sd[i] ? 3 : bars[i].l <= vwap[i] - 2 * sd[i] ? 2 : 0;
  const depthShort = (i: number) =>
    bars[i].h >= vwap[i] + 3 * sd[i] ? 3 : bars[i].h >= vwap[i] + 2 * sd[i] ? 2 : 0;

  const trades: Trade[] = [];
  const skipped: Skipped[] = [];
  let signals = 0;

  // Episode trackers per side, and the last finished episode for divergences.
  let epL: Episode | null = null;
  let epS: Episode | null = null;
  let prevL: { idx: number; low: number; rsi: number } | null = null;
  let prevS: { idx: number; high: number; rsi: number } | null = null;
  let cands: Candidate[] = [];
  // Confirmation queue: candidates whose signal fired, waiting for their bars.
  let pending: { c: Candidate; signalIdx: number }[] = [];

  // Risk state
  let equity = P.startEquity;
  let busyUntil = -1; // bar index the open position exits on
  let curDay = -1;
  let dayStartEq = equity;
  let dayTrades = 0;
  let dayConsec = 0;
  let dayStopped = false;
  let curWeek = -1;
  let weekStartEq = equity;
  let lastLossExit = -Infinity;

  // Entry at the close of bar i, after the window, filters and risk gates.
  const enter = (c: Candidate, i: number) => {
    const b = bars[i];
    // Entry candidate at the close of bar i.
    const entryAt = b.t + 300;
    const skip = (why: string) => skipped.push({ time: entryAt, side: c.side, why });
    if (!inWindow(entryAt, P.entryWindow)) {
      skip("window");
      return;
    }
    let volAt = -1;
    if (bigVol && (c.kind !== "amd" || P.amdNeedVol) && ((c.kind !== "pdr" && c.kind !== "pdn" && c.kind !== "pdb") || P.pdrNeedVol)) {
      for (let j = c.ep.start; j <= i; j++) if (bigVol[j] === 1) { volAt = j; break; }
      if (volAt < 0) {
        skip("no_stop_volume");
        return;
      }
    }
    // Bands are one SD apart: the close's place in its gap, from the band behind it.
    const bx = sd[i] > 0 ? (c.side === "long" ? b.c - vwap[i] : vwap[i] - b.c) / sd[i] : 0;
    const bandFrac = bx - Math.floor(bx);
    if (!c.kind && P.maxEntryBandFrac > 0 && sd[i] > 0) {
      if (bandFrac > P.maxEntryBandFrac) {
        skip("mid_band");
        return;
      }
    }
    if (!c.kind && P.requireDivergence && !c.divergence) {
      skip("no_divergence");
      return;
    }
    if (P.noAgainstBars > 0) {
      const d = c.side === "long" ? 1 : -1;
      for (let j = Math.max(1, i - P.noAgainstBars); j < i; j++) {
        if ((bars[j].o - bars[j].c) * d >= P.impulseBodyAtr * atr[j - 1]) {
          skip("against_impulse");
          return;
        }
      }
    }
    if (i < busyUntil) {
      skip("in_position");
      return;
    }
    // Risk gates, New York day and week.
    const ny = nyClock(entryAt);
    if (ny.day !== curDay) {
      curDay = ny.day;
      dayStartEq = equity;
      dayTrades = 0;
      dayConsec = 0;
      dayStopped = false;
    }
    const week = Math.floor((ny.day - 4) / 7); // weeks start on Monday
    if (week !== curWeek) {
      curWeek = week;
      weekStartEq = equity;
    }
    if (P.riskGates) {
      if (dayStopped) { skip("3_losses"); return; }
      if (equity - dayStartEq <= -P.dailyLossPct * dayStartEq) { skip("daily_loss"); return; }
      if (equity - weekStartEq <= -P.weeklyLossPct * weekStartEq) { skip("weekly_loss"); return; }
      if (dayTrades >= P.maxTradesPerDay) { skip("max_trades"); return; }
      if (entryAt - lastLossExit < P.pauseAfterLossSec) { skip("pause"); return; }
    }
    const tr = simulate(c, i, P, m, bars, vwap, sd, rsi, atr, fundT, funding, equity, trades.length + 1, hl, exec);
    if (typeof tr === "string") {
      skip(tr);
      return;
    }
    if (volAt >= 0) tr.stopVolTime = bars[volAt].t;
    tr.bandFrac = Math.round(bandFrac * 1000) / 1000;
    tr.entryKind = c.kind ?? "reversion";
    if (!c.kind) tr.confirmBand = P.confirmBand > 0 ? Math.min(c.ep.depth, P.confirmBand) : c.ep.depth;
    if ((c.kind === "pdr" || c.kind === "pdn" || c.kind === "pdb") && dl) {
      const d = dl.day[i];
      const useHigh = c.kind === "pdb" ? c.side === "long" : c.side === "short";
      const lv = (useHigh ? dl.hi : dl.lo).get(d - 1);
      if (lv !== undefined) {
        tr.structPrice = lv;
        tr.structTime = (d - 1) * 86400;
      }
    }
    if (c.kind === "amd") {
      tr.structTime = bars[c.ep.start].t;
      tr.structPrice = c.side === "long" ? bars[c.ep.start].l : bars[c.ep.start].h;
    }
    trades.push(tr);
    equity = tr.equityAfter;
    busyUntil = barIndexAt(bars, tr.exitTime, i);
    dayTrades++;
    if (tr.pnl < 0) {
      dayConsec++;
      lastLossExit = tr.exitTime;
      if (dayConsec >= P.maxConsecLosses) dayStopped = true;
    } else dayConsec = 0;
  };

  type Piv = { idx: number; px: number; swept: number; ext: number };
  const pivL: Piv[] = [];
  const pivS: Piv[] = [];

  for (let i = 1; i < n; i++) {
    if (Number.isNaN(rsi[i]) || Number.isNaN(st.d[i])) continue;
    const b = bars[i];

    // ---- long episode
    if (rsi[i] < P.rsiReentry) {
      if (!epL) {
        epL = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: b.l, extremeBar: i, depth: depthLong(i) };
        cands = cands.filter((c) => c.side !== "long");
      } else {
        if (rsi[i] < epL.minRsi) {
          epL.minRsi = rsi[i];
          epL.extremeIdx = i;
        }
        if (b.l < epL.extreme) {
          epL.extreme = b.l;
          epL.extremeBar = i;
        }
        epL.depth = Math.max(epL.depth, depthLong(i));
      }
    } else if (epL) {
      if (b.l < epL.extreme) {
        epL.extreme = b.l;
        epL.extremeBar = i;
      }
      epL.depth = Math.max(epL.depth, depthLong(i));
      const ep = epL;
      epL = null;
      const div = !!prevL && i - prevL.idx <= P.divergenceLookback && ep.extreme < prevL.low && ep.minRsi > prevL.rsi;
      prevL = { idx: i, low: ep.extreme, rsi: ep.minRsi };
      if (ep.minRsi < P.rsiExtreme && ep.depth >= P.minDepth) {
        let cross = -1;
        for (let j = i; j >= Math.max(1, i - P.crossWindow); j--) if (crossUp(j)) { cross = j; break; }
        cands.push({ side: "long", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: cross, divergence: div });
      }
    }

    // ---- short episode (mirror)
    if (rsi[i] > 100 - P.rsiReentry) {
      if (!epS) {
        epS = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: b.h, extremeBar: i, depth: depthShort(i) };
        cands = cands.filter((c) => c.side !== "short");
      } else {
        if (rsi[i] > epS.minRsi) {
          epS.minRsi = rsi[i];
          epS.extremeIdx = i;
        }
        if (b.h > epS.extreme) {
          epS.extreme = b.h;
          epS.extremeBar = i;
        }
        epS.depth = Math.max(epS.depth, depthShort(i));
      }
    } else if (epS) {
      if (b.h > epS.extreme) {
        epS.extreme = b.h;
        epS.extremeBar = i;
      }
      epS.depth = Math.max(epS.depth, depthShort(i));
      const ep = epS;
      epS = null;
      const div = !!prevS && i - prevS.idx <= P.divergenceLookback && ep.extreme > prevS.high && ep.minRsi < prevS.rsi;
      prevS = { idx: i, high: ep.extreme, rsi: ep.minRsi };
      if (ep.minRsi > 100 - P.rsiExtreme && ep.depth >= P.minDepth) {
        let cross = -1;
        for (let j = i; j >= Math.max(1, i - P.crossWindow); j--) if (crossDn(j)) { cross = j; break; }
        cands.push({ side: "short", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: cross, divergence: div });
      }
    }

    // ---- candidates waiting for the stochastic cross
    const still: Candidate[] = [];
    for (const c of cands) {
      if (c.crossIdx < 0 && i > c.reentryIdx) {
        if (c.side === "long" ? crossUp(i) : crossDn(i)) c.crossIdx = i;
      }
      if (P.impulse === "only" || P.reversionOff) continue;
      if (c.crossIdx >= 0 || !P.requireCross) {
        signals++;
        pending.push({ c, signalIdx: Math.max(c.crossIdx, c.reentryIdx) });
      } else if (i - c.reentryIdx < P.crossWindow) {
        still.push(c);
      }
    }
    cands = still;

    // ---- confirmation bars, then entry at the close of the last one
    const keep: typeof pending = [];
    for (const p of pending) {
      const { c } = p;
      const first = P.entryRule === "first_close";
      if (first ? i < p.signalIdx : i <= p.signalIdx) {
        keep.push(p);
        continue;
      }
      const k = P.confirmBand > 0 ? Math.min(c.ep.depth, P.confirmBand) : c.ep.depth;
      const band = c.side === "long" ? vwap[i] - k * sd[i] : vwap[i] + k * sd[i];
      const ok = c.side === "long" ? b.c > band : b.c < band;
      // Keep the leg's extreme up to date through the confirmation bars.
      if (c.side === "long" && b.l < c.ep.extreme) c.ep.extreme = b.l;
      if (c.side === "short" && b.h > c.ep.extreme) c.ep.extreme = b.h;
      if (first) {
        // A new RSI extreme starts another leg: this one is over.
        const again = c.side === "long" ? rsi[i] < P.rsiReentry : rsi[i] > 100 - P.rsiReentry;
        if (again && i > c.reentryIdx) continue;
        if (!ok) {
          if (i - p.signalIdx < P.maxWaitBars) keep.push(p);
          continue;
        }
      } else {
        if (!ok) continue; // failed confirmation: dropped
        if (i - p.signalIdx < P.confirmBars) {
          keep.push(p);
          continue;
        }
      }
      enter(c, i);
    }
    pending = keep;

    // ---- momentum through the VWAP or a whole band, entered at this bar's close
    if (P.impulse !== "off" && sd[i] > 0) {
      for (const side of ["long", "short"] as Side[]) {
        const d = side === "long" ? 1 : -1;
        const xc = ((b.c - vwap[i]) / sd[i]) * d;
        const xo = ((b.o - vwap[i]) / sd[i]) * d;
        const xFar = (((side === "long" ? b.l : b.h) - vwap[i]) / sd[i]) * d;
        // First band line past the bar's far end, toward the VWAP.
        const j = Math.floor(xFar) + 1;
        let kind: Candidate["kind"];
        // The bar has to move the trade's way: a bar that fell into the bands is no long.
        if (j <= P.bandJumpMaxBand && xc > j + 1 && (b.c - b.o) * d > 0 && (!P.bandJumpOpen || xo < j)) kind = "band_jump";
        else if (xo < 0 && xc > 0 && (b.c - b.o) * d >= P.impulseBodyAtr * atr[i - 1] && !(P.vwapBreakNear > 0 && xc < 1 && xc >= 1 - P.vwapBreakNear)) kind = "vwap_break";
        if (!kind) continue;
        signals++;
        const from = Math.max(0, i - P.impulseVolBars + 1);
        const ep: Episode = { start: from, minRsi: rsi[i], extremeIdx: i, extreme: side === "long" ? b.l : b.h, extremeBar: i, depth: Math.max(0, Math.min(3, -Math.floor(xFar))) };
        enter({ side, ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind }, i);
      }
    }

    // ---- range fade at the previous day's high / low
    if (dl && sd[i] > 0) {
      const d = dl.day[i];
      if (d !== pd.day) Object.assign(pd, { day: d, upExt: NaN, dnExt: NaN, upStart: -1, dnStart: -1, upDone: false, dnDone: false, upNear: false, dnNear: false });
      const sweepOn = P.pdrMode === "sweep" || P.pdrMode === "both";
      const nearOn = P.pdrMode === "near" || P.pdrMode === "both";
      const near = P.pdrNearAtr * (atr[i - 1] || 0);
      const pdh = dl.hi.get(d - 1);
      const pdl = dl.lo.get(d - 1);
      const ok = !P.pdrRangeOnly || rangeDay.has(d);
      // Breakout: the first close past the level, from a close inside it.
      if (P.pdrMode === "breakout" && ok) {
        const pc = bars[i - 1].c;
        const body = P.pdbBodyAtr * (atr[i - 1] || 0);
        if (pdh !== undefined && !pd.upNear && pc <= pdh && b.c > pdh && b.c - b.o >= body) {
          pd.upNear = true;
          signals++;
          const ep: Episode = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: b.l, extremeBar: i, depth: 0 };
          enter({ side: "long", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdb" }, i);
        }
        if (pdl !== undefined && !pd.dnNear && pc >= pdl && b.c < pdl && b.o - b.c >= body) {
          pd.dnNear = true;
          signals++;
          const ep: Episode = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: b.h, extremeBar: i, depth: 0 };
          enter({ side: "short", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdb" }, i);
        }
      }
      // A break of the level today rules out the "near" fade for the rest of the day.
      if (pdh !== undefined && b.h > pdh && pd.upStart < 0) pd.upStart = i;
      if (pdl !== undefined && b.l < pdl && pd.dnStart < 0) pd.dnStart = i;
      // Came close to the level without taking it, and the bar closed against it.
      if (nearOn && ok && pdh !== undefined && pd.upStart < 0 && !pd.upNear && near > 0 && b.h <= pdh && pdh - b.h <= near && b.c < b.o && vwap[i] < b.c && !(b.h > pdh)) {
        pd.upNear = true;
        signals++;
        const ext = P.pdrNearStop === "level" ? pdh : b.h;
        const ep: Episode = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: ext, extremeBar: i, depth: 0 };
        enter({ side: "short", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdn" }, i);
      }
      if (nearOn && ok && pdl !== undefined && pd.dnStart < 0 && !pd.dnNear && near > 0 && b.l >= pdl && b.l - pdl <= near && b.c > b.o && vwap[i] > b.c) {
        pd.dnNear = true;
        signals++;
        const ext = P.pdrNearStop === "level" ? pdl : b.l;
        const ep: Episode = { start: i, minRsi: rsi[i], extremeIdx: i, extreme: ext, extremeBar: i, depth: 0 };
        enter({ side: "long", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdn" }, i);
      }
      if (sweepOn && pdh !== undefined && !pd.upDone) {
        if (b.h > pdh) {
          if (pd.upStart < 0) pd.upStart = i;
          pd.upExt = Number.isNaN(pd.upExt) ? b.h : Math.max(pd.upExt, b.h);
        }
        if (pd.upStart >= 0 && b.c < pdh - P.reclaimAtr * (atr[i - 1] || 0)) {
          pd.upDone = true;
          if (ok && vwap[i] < b.c) {
            signals++;
            const ep: Episode = { start: pd.upStart, minRsi: rsi[i], extremeIdx: i, extreme: pd.upExt, extremeBar: i, depth: 0 };
            enter({ side: "short", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdr" }, i);
          }
        }
      }
      if (sweepOn && pdl !== undefined && !pd.dnDone) {
        if (b.l < pdl) {
          if (pd.dnStart < 0) pd.dnStart = i;
          pd.dnExt = Number.isNaN(pd.dnExt) ? b.l : Math.min(pd.dnExt, b.l);
        }
        if (pd.dnStart >= 0 && b.c > pdl + P.reclaimAtr * (atr[i - 1] || 0)) {
          pd.dnDone = true;
          if (ok && vwap[i] > b.c) {
            signals++;
            const ep: Episode = { start: pd.dnStart, minRsi: rsi[i], extremeIdx: i, extreme: pd.dnExt, extremeBar: i, depth: 0 };
            enter({ side: "long", ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "pdr" }, i);
          }
        }
      }
    }

    // ---- AMD: a structure low is traded through and a close takes it back
    if (P.amd && sd[i] > 0) {
      const N = P.amdPivot;
      const pIdx = i - N;
      if (pIdx - N >= 0) {
        let isLow = true;
        let isHigh = true;
        for (let j = pIdx - N; j <= i; j++) {
          if (j === pIdx) continue;
          if (j < pIdx ? bars[j].l <= bars[pIdx].l : bars[j].l < bars[pIdx].l) isLow = false;
          if (j < pIdx ? bars[j].h >= bars[pIdx].h : bars[j].h > bars[pIdx].h) isHigh = false;
        }
        if (isLow && (!P.amdVwapSide || bars[pIdx].l < vwap[pIdx])) pivL.push({ idx: pIdx, px: bars[pIdx].l, swept: -1, ext: bars[pIdx].l });
        if (isHigh && (!P.amdVwapSide || bars[pIdx].h > vwap[pIdx])) pivS.push({ idx: pIdx, px: bars[pIdx].h, swept: -1, ext: bars[pIdx].h });
      }
      for (const side of ["long", "short"] as Side[]) {
        const long = side === "long";
        const list = long ? pivL : pivS;
        let fired = false;
        for (let q = list.length - 1; q >= 0; q--) {
          const pv = list[q];
          if (i - pv.idx > P.amdMaxAge) {
            list.splice(q, 1);
            continue;
          }
          if (pv.idx >= i - N) continue;
          const far = long ? b.l : b.h;
          if (pv.swept < 0) {
            if ((far - pv.px) * (long ? 1 : -1) < 0) {
              pv.swept = i;
              pv.ext = far;
            } else continue;
          } else if ((far - pv.ext) * (long ? 1 : -1) < 0) pv.ext = far;
          const m = P.reclaimAtr * (atr[i - 1] || 0);
          const back = long ? b.c > pv.px + m : b.c < pv.px - m;
          if (!back) {
            if (i - pv.swept >= P.amdWait) list.splice(q, 1);
            continue;
          }
          list.splice(q, 1);
          if (fired) continue;
          fired = true;
          signals++;
          const xs = ((pv.ext - vwap[i]) / sd[i]) * (long ? -1 : 1);
          const ep: Episode = { start: pv.idx, minRsi: rsi[i], extremeIdx: pv.swept, extreme: pv.ext, extremeBar: pv.swept, depth: Math.max(0, Math.min(3, Math.floor(xs))) };
          enter({ side, ep, reentryIdx: i, rsiAtReentry: rsi[i], crossIdx: i, divergence: false, kind: "amd" }, i);
        }
      }
    }
  }
  return { trades, skipped, signals };
}

type DayLevels = { day: Int32Array; runHi: Float64Array; runLo: Float64Array; hi: Map<number, number>; lo: Map<number, number> };

/** Per bar: its UTC day and that day's high and low so far; per day: its full high and low. */
function dayLevels(bars: Bar5[]): DayLevels {
  const n = bars.length;
  const day = new Int32Array(n);
  const runHi = new Float64Array(n);
  const runLo = new Float64Array(n);
  const hi = new Map<number, number>();
  const lo = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const d = Math.floor(bars[i].t / 86400);
    day[i] = d;
    const same = i > 0 && day[i - 1] === d;
    runHi[i] = same ? Math.max(runHi[i - 1], bars[i].h) : bars[i].h;
    runLo[i] = same ? Math.min(runLo[i - 1], bars[i].l) : bars[i].l;
    hi.set(d, runHi[i]);
    lo.set(d, runLo[i]);
  }
  return { day, runHi, runLo, hi, lo };
}

function barIndexAt(bars: Bar5[], timeSec: number, from: number): number {
  let j = from;
  while (j < bars.length && bars[j].t + 300 <= timeSec) j++;
  return j;
}

function simulate(
  c: Candidate,
  ei: number,
  P: Params,
  m: M1,
  bars: Bar5[],
  vwap: Float64Array,
  sd: Float64Array,
  rsi: Float64Array,
  atr: Float64Array,
  fundT: number[],
  funding: [number, number][],
  equity: number,
  id: number,
  hl: DayLevels | null = null,
  exec: ExecData | null = null,
): Trade | string {
  // Levels (stop, bands, targets) and close-based exits read the signal chart; fills, intrabar
  // stops and targets, and the closing prices come from the execution venue's own candles.
  const xb = exec ? exec.bars : bars;
  const xm = exec ? exec.m : m;
  const long = c.side === "long";
  const dir = long ? 1 : -1;
  // Momentum entries (VWAP break, band jump) have their own stop and exits; AMD exits like the reversion.
  const mom = !!c.kind && c.kind !== "amd" && c.kind !== "pdr" && c.kind !== "pdn";
  const minRR = c.kind === "amd" && P.amdMinRR >= 0 ? P.amdMinRR : (c.kind === "pdr" || c.kind === "pdn" || c.kind === "pdb") && P.pdrMinRR >= 0 ? P.pdrMinRR : P.minRR;
  const eb = bars[ei];
  const planned = xb[ei].c;
  const entry = planned * (1 + dir * P.slippage);
  let ext = c.ep.extreme;
  if (P.stopSwingBars > 0 && (P.stopSwingFor === "all" || mom)) {
    for (let j = Math.max(0, ei - P.stopSwingBars + 1); j <= ei; j++) ext = long ? Math.min(ext, bars[j].l) : Math.max(ext, bars[j].h);
  }
  const pad = Math.max(P.tick, ext * P.stopBufferPct);
  let stop = long ? ext - pad : ext + pad;
  if (P.stopAtVwap && mom && (entry - vwap[ei]) * dir > 0 && (vwap[ei] - stop) * dir > 0) {
    stop = long ? vwap[ei] - Math.max(P.tick, vwap[ei] * P.stopBufferPct) : vwap[ei] + Math.max(P.tick, vwap[ei] * P.stopBufferPct);
  }
  if ((entry - stop) * dir <= 0) return "no_stop";
  let stopCut = false;
  let stopFloor = false;
  const swing = Math.abs(entry - stop);
  const tooWidePct = P.maxStopPct > 0 && swing / entry > P.maxStopPct;
  const tooWideAtr = P.maxStopAtr > 0 && atr[ei] > 0 && swing > P.maxStopAtr * atr[ei];
  if (tooWidePct || tooWideAtr) {
    if (P.wideStop === "skip") return tooWidePct ? "stop_too_wide" : "stop_over_ATR_limit";
    stop = entry * (1 - dir * P.maxStopPct);
    stopCut = true;
  } else if (Math.abs(entry - stop) / entry < P.minStopPct) {
    stop = entry * (1 - dir * P.minStopPct);
    stopFloor = true;
  }
  const dist = Math.abs(entry - stop);
  const riskUsd = equity * P.riskPct;
  let size = riskUsd / dist;
  // Liquidation at least twice the stop's distance away, so the stop always comes first.
  const lev = P.autoLeverage ? Math.max(1, Math.min(P.leverage, Math.floor(1 / (2 * (dist / entry) + P.maintMargin)))) : P.leverage;
  let levCapped = false;
  if ((size * entry) / equity > lev) {
    size = (equity * lev) / entry;
    levCapped = true;
  }
  const notional = size * entry;
  const liq = entry * (1 - dir * (1 / lev - P.maintMargin));

  // The entry day's last bar: past it the VWAP restarts, and with frozen levels
  // the trade keeps measuring against that bar's VWAP and bands.
  const day0 = Math.floor(eb.t / 86400);
  let dayLast = ei;
  while (dayLast + 1 < bars.length && Math.floor(bars[dayLast + 1].t / 86400) === day0) dayLast++;
  const lk = (k: number) => (P.levelsAfterDayEnd === "frozen" ? Math.min(k, dayLast) : k);
  // Levels from far to near the VWAP, as prices at bar k.
  const level = (idx: number, k0: number) => {
    const k = lk(k0);
    return idx === 2 ? vwap[k] : long ? vwap[k] - (2 - idx) * sd[k] : vwap[k] + (2 - idx) * sd[k];
  };
  const above = (p: number, lv: number) => (long ? p > lv : p < lv);

  let mode: "ladder" | "fixed" = "ladder";
  let fixedTp = 0;
  let tIdx = 0;
  let targetLevel0 = "2R";
  const fixed2R = () => {
    mode = "fixed";
    fixedTp = entry + dir * P.clippedTargetR * dist;
    targetLevel0 = "2R";
  };
  if (stopCut) {
    fixed2R();
  } else if (P.exitMode !== "dynamic") {
    mode = "fixed";
    let li = P.exitMode === "band1" ? 1 : 2;
    while (li <= 2 && !above(level(li, ei), entry)) li++;
    if (li > 2) fixed2R();
    else {
      fixedTp = level(li, ei);
      targetLevel0 = LEVEL_NAMES[li];
    }
  } else {
    while (tIdx <= 2 && !above(level(tIdx, ei), entry)) tIdx++;
    if (tIdx > 2) fixed2R();
    else targetLevel0 = LEVEL_NAMES[tIdx];
  }
  if (hl && !stopCut && (P.hlFor === "momentum" ? mom : mode === "fixed" && targetLevel0 === "2R")) {
    const reach = (p: number) => ((p - entry) * dir) / dist;
    const d0 = hl.day[ei];
    const lv: [number, string][] = [];
    if (P.hlTarget === "today" || P.hlTarget === "days") lv.push([long ? hl.runHi[ei] : hl.runLo[ei], long ? "Day high" : "Day low"]);
    const back = P.hlTarget === "prev" ? 1 : P.hlTarget === "days" ? P.hlDays : 0;
    for (let k = 1; k <= back; k++) {
      const v = (long ? hl.hi : hl.lo).get(d0 - k);
      if (v !== undefined) lv.push([v, k === 1 ? (long ? "PDH" : "PDL") : `${long ? "High" : "Low"} D-${k}`]);
    }
    const ahead = lv.filter((x) => reach(x[0]) > 0).sort((a, b) => reach(a[0]) - reach(b[0]));
    const pick = P.hlPick === "valid" ? ahead.find((x) => reach(x[0]) >= minRR - 1e-9) : ahead[0];
    if (pick) {
      mode = "fixed";
      fixedTp = pick[0] * (1 - dir * P.hlFront);
      targetLevel0 = pick[1];
    } else if (P.hlNone === "skip") return "no_level";
    else if (P.hlNone === "none") {
      mode = "fixed";
      fixedTp = long ? Infinity : -Infinity;
      targetLevel0 = "None";
    } else fixed2R();
  }
  if (minRR > 0 && !stopCut) {
    const reach = (p: number) => ((p - entry) * dir) / dist;
    const first = mode === "fixed" ? fixedTp : level(tIdx, ei);
    if (reach(first) < minRR - 1e-9) {
      if (P.minRRAction === "skip") return "low_rr";
      if (mode === "ladder") while (tIdx <= 2 && reach(level(tIdx, ei)) < minRR - 1e-9) tIdx++;
      if (mode === "fixed" || tIdx > 2) {
        mode = "fixed";
        fixedTp = entry + dir * minRR * dist;
        targetLevel0 = `${minRR}R`;
      } else targetLevel0 = LEVEL_NAMES[tIdx];
    }
  }
  const target0 = mode === "fixed" ? fixedTp : level(tIdx, ei);
  let floor = -1;

  let exit = 0;
  let exitTime = 0;
  let reason: ExitReason = "data_end";
  let maker = false;
  let best = entry;
  let worst = entry;
  // The working stop: the plan's stop until break even.
  let live = stop;
  let beTime = 0;
  const beTrigger = P.beAtR > 0 ? entry + dir * P.beAtR * dist : NaN;
  const beStop = entry * (1 + dir * P.beOffsetPct);
  // Time limit, as the close time of the bar it falls on.
  const entryClose = eb.t + 300;
  const holdAt =
    P.holdLimit === "bars" ? entryClose + P.holdBars * 300
    : P.holdLimit === "utc" ? (() => { const h = P.holdUtcHour * 3600; const d0 = Math.floor(entryClose / 86400) * 86400 + h; return d0 > entryClose ? d0 : d0 + 86400; })()
    : Infinity;
  let holdDone = false;
  const zAt = (p: number, k: number) => { const q = lk(k); return sd[q] > 0 ? ((p - vwap[q]) / sd[q]) * dir : 0; };
  let backArmed = P.exitBackBand > 0 && zAt(eb.c, ei) >= P.exitBackBand;
  const rejLine = Math.min(3, Math.floor(zAt(eb.c, ei)) + 1);
  let rejCount = 0;
  let rejDone = !(P.rejectBand1 > 0 && mom);
  let rsiArmed = false;
  let vwapArmed = zAt(eb.c, ei) > 0;

  outer: for (let k = ei + 1; k < bars.length; k++) {
    const bk = bars[k];
    const xk = xb[k];
    // Resting limit: fixed target, or the VWAP once it is the target (priced at the last close).
    const limit = mode === "fixed" ? fixedTp : tIdx === 2 ? vwap[lk(k - 1)] : NaN;
    for (let q = xk.m0; q < xk.m1; q++) {
      const hi = xm.h[q];
      const lo = xm.l[q];
      const adverse = long ? lo : hi;
      const fav = long ? hi : lo;
      if ((adverse - live) * dir <= 0) {
        const op = xm.o[q];
        exit = (op - live) * dir < 0 ? op : live;
        exit *= 1 - dir * P.slippage;
        exitTime = xm.t[q] + 60;
        reason = beTime ? "breakeven" : "stop";
        if (long ? lo < worst : hi > worst) worst = long ? lo : hi;
        break outer;
      }
      if (long ? lo < worst : hi > worst) worst = adverse;
      if (!Number.isNaN(limit) && (fav - limit) * dir >= 0) {
        if (long ? limit > best : limit < best) best = limit;
        exit = limit;
        exitTime = xm.t[q] + 60;
        reason = "target";
        maker = true;
        break outer;
      }
      if (long ? fav > best : fav < best) best = fav;
      // Reaching the trigger moves the stop from the next minute on: inside one
      // candle there is no telling whether the pullback came before the high.
      if (!beTime && !Number.isNaN(beTrigger) && (fav - beTrigger) * dir >= 0) {
        beTime = xm.t[q] + 60;
        live = beStop;
      }
    }
    const close = bk.c;
    const fill = xk.c;
    const endOfDay = (bk.t + 300) % 86400 === 0;
    if (mom) {
      let out: ExitReason | null = null;
      const zc = zAt(close, k);
      if (P.exitBackBand > 0) {
        if (zc >= P.exitBackBand) backArmed = true;
        else if (backArmed) out = "lost_level";
      }
      if (P.exitVwapBack) {
        if (zc > 0) vwapArmed = true;
        else if (!out && vwapArmed) out = "lost_level";
      }
      if (!out && P.impExitRsi > 0) {
        if (long ? rsi[k] > 100 - P.impExitRsi : rsi[k] < P.impExitRsi) rsiArmed = true;
        else if (rsiArmed && (long ? rsi[k] <= 100 - P.rsiReentry : rsi[k] >= P.rsiReentry)) out = "reject";
      }
      if (!out && !rejDone) {
        if (zc >= rejLine) rejDone = true;
        else if (zAt(long ? bk.h : bk.l, k) >= rejLine) {
          if (++rejCount >= P.rejectBand1) {
            rejDone = true;
            if (P.rejectAction === "close") out = "band_reject";
            else if ((beStop - live) * dir > 0) {
              live = beStop;
              if (!beTime) beTime = bk.t + 300;
            }
          }
        } else rejCount = 0;
      }
      if (out) {
        exit = fill * (1 - dir * P.slippage);
        exitTime = bk.t + 300;
        reason = out;
        break;
      }
    }
    if (!holdDone && bk.t + 300 >= holdAt) {
      holdDone = true;
      if (P.holdAction === "close") {
        exit = fill * (1 - dir * P.slippage);
        exitTime = bk.t + 300;
        reason = "time_limit";
        break;
      }
      // Break even past both fees and slippage, from the next minute on.
      const cover = entry * (1 + dir * (2 * P.takerFee + 2 * P.slippage));
      if ((cover - live) * dir > 0) {
        live = cover;
        if (!beTime) beTime = bk.t + 300;
      }
    }
    if (mode === "ladder") {
      let out: ExitReason | null = null;
      const tgt = level(tIdx, k);
      if (tIdx < 2) {
        if (above(close, tgt)) {
          floor = tIdx;
          tIdx++;
          while (tIdx <= 2 && above(close, level(tIdx, k))) {
            floor = tIdx;
            tIdx++;
          }
          if (tIdx > 2) out = "above_vwap";
        } else if ((long ? bk.h >= tgt : bk.l <= tgt)) {
          out = "reject";
        } else if (floor >= 0 && !above(close, level(floor, k))) {
          out = "lost_level";
        }
      } else if (floor >= 0 && !above(close, level(floor, k))) {
        out = "lost_level";
      }
      if (out) {
        exit = fill * (1 - dir * P.slippage);
        exitTime = bk.t + 300;
        reason = out;
        break;
      }
    }
    if (endOfDay && P.closeAtDayEnd) {
      exit = fill * (1 - dir * P.slippage);
      exitTime = bk.t + 300;
      reason = "day_end";
      break;
    }
  }
  if (!exitTime) {
    const last = xb[xb.length - 1];
    exit = last.c;
    exitTime = last.t + 300;
  }

  // The plan as drawn: entry to the first target or the plan's stop, whichever
  // price reached first, even after an early exit.
  let boxEnd = exitTime;
  let boxHit: "target" | "stop" | "" = "";
  {
    const lastK = Math.min(xb.length - 1, ei + 48);
    scan: for (let k = ei + 1; k <= lastK; k++) {
      for (let q = xb[k].m0; q < xb[k].m1; q++) {
        if (((long ? xm.l[q] : xm.h[q]) - stop) * dir <= 0) boxHit = "stop";
        else if (((long ? xm.h[q] : xm.l[q]) - target0) * dir >= 0) boxHit = "target";
        if (boxHit) {
          boxEnd = Math.max(exitTime, xm.t[q] + 60);
          break scan;
        }
      }
    }
    if (!boxHit) boxEnd = Math.max(exitTime, xb[lastK].t + 300);
  }

  const entryAt = eb.t + 300;
  const fees = notional * P.takerFee + size * exit * (maker ? P.makerFee : P.takerFee);
  let fund = 0;
  for (let f = lowerBound(fundT, entryAt + 1); f < fundT.length && fundT[f] <= exitTime; f++) {
    fund += dir * funding[f][1] * notional;
  }
  const gross = size * (exit - entry) * dir;
  const pnl = gross - fees - fund;
  const ny = nyClock(entryAt);
  const s = sd[ei] || 1;
  return {
    id,
    side: c.side,
    episodeStart: bars[c.ep.start].t,
    extremeTime: bars[c.ep.extremeIdx].t,
    reentryTime: bars[c.reentryIdx].t,
    crossTime: c.crossIdx >= 0 ? bars[c.crossIdx].t : bars[c.reentryIdx].t,
    signalTime: bars[Math.max(c.crossIdx, c.reentryIdx)].t,
    entryBar: eb.t,
    entryTime: entryAt,
    entry: round(entry),
    stop: round(stop),
    stopCut,
    stopFloor,
    beTime,
    target0: round(target0),
    targetLevel0,
    boxEnd,
    boxHit,
    exitTime,
    exit: round(exit),
    reason,
    reached: floor >= 0 ? LEVEL_NAMES[floor] : "",
    minRsi: round(c.ep.minRsi, 2),
    rsiAtReentry: round(c.rsiAtReentry, 2),
    depth: c.ep.depth as 0 | 1 | 2 | 3,
    divergence: c.divergence,
    bandsWidthPct: round(((6 * sd[ei]) / vwap[ei]) * 100, 3),
    sigmaAtEntry: round((eb.c - vwap[ei]) / s, 2),
    stopPct: round((dist / entry) * 100, 3),
    size: round(size, 5),
    notional: round(notional, 2),
    leverageUsed: round(notional / equity, 1),
    leverageSet: lev,
    levCapped,
    liq: round(liq),
    riskUsd: round(riskUsd, 4),
    fees: round(fees, 4),
    funding: round(fund, 4),
    pnl: round(pnl, 4),
    r: round(pnl / riskUsd, 3),
    grossR: round(gross / riskUsd, 3),
    mfeR: round(((best - entry) * dir) / dist, 2),
    maeR: round(((worst - entry) * dir) / dist, 2),
    equityAfter: round(equity + pnl, 4),
    nyHour: Math.floor(ny.minutes / 60),
    nyWeekday: ny.weekday,
    ...(exec ? { signalClose: round(eb.c) } : {}),
  };
}

function lowerBound(a: number[], x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function round(x: number, d = 1): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

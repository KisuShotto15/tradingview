/**
 * Day-by-day backtesting: the trading window and the calendar arithmetic
 * behind "pick a day, start at the window, jump to the next/previous day".
 *
 * The window is the journal's operating hours: one hour before the New York
 * open to one hour after the close, **08:30–17:00 New York time**, Monday to
 * Friday. It is expressed in New York wall-clock time and converted per date,
 * so it follows daylight saving exactly (13:30 UTC in summer, 14:30 in winter)
 * rather than drifting an hour for half the year as a fixed UTC offset would.
 *
 * Pure and dependency-free: dates travel as `YYYY-MM-DD` strings, which is
 * also what an `<input type="date">` produces.
 */

export const SESSION_TZ = "America/New_York";
/** Window start, minutes after New York midnight (08:30). */
export const WINDOW_START_MIN = 8 * 60 + 30;
/** Window end, minutes after New York midnight (17:00). */
export const WINDOW_END_MIN = 17 * 60;

const nyParts = new Intl.DateTimeFormat("en-US", {
  timeZone: SESSION_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** New York's offset from UTC at an instant, in milliseconds (negative). */
function nyOffsetMs(instantMs: number): number {
  const p: Record<string, number> = {};
  for (const part of nyParts.formatToParts(new Date(instantMs))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

function parseDate(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y, m, d];
}

/** The instant (unix seconds) New York's clock reads `minutes` past midnight on `date`. */
export function nyWallToUnix(date: string, minutes: number): number {
  const [y, m, d] = parseDate(date);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  // Two passes: the offset is read at the guess, and the guess moves by it.
  // The second pass settles the case where the first guess sits on the other
  // side of a DST change from the answer.
  let t = wall - nyOffsetMs(wall);
  t = wall - nyOffsetMs(t);
  return Math.floor(t / 1000);
}

/** The day's operating window as unix seconds: [start, end). */
export function sessionWindow(date: string): { start: number; end: number } {
  return {
    start: nyWallToUnix(date, WINDOW_START_MIN),
    end: nyWallToUnix(date, WINDOW_END_MIN),
  };
}

/**
 * Where a day session's data ends: the close of that date's **UTC** day
 * (00:00 UTC the next day), not the window's 17:00 New York. The window is
 * where the session starts and what it shows; a trade opened in it has to be
 * able to play out past the cash close, so the bars after 17:00 are loaded
 * and stepping only stops at the UTC close.
 */
export function sessionDataEnd(date: string): number {
  const [y, m, d] = parseDate(date);
  return Date.UTC(y, m - 1, d + 1) / 1000;
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function weekday(date: string): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isTradingDay(date: string): boolean {
  const w = weekday(date);
  return w >= 1 && w <= 5;
}

function addDays(date: string, n: number): string {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The next (`dir` = 1) or previous (`dir` = -1) weekday after `date`. */
export function shiftTradingDay(date: string, dir: 1 | -1): string {
  let next = addDays(date, dir);
  while (!isTradingDay(next)) next = addDays(next, dir);
  return next;
}

/** Today's date in New York, the calendar the window is defined on. */
export function nyToday(nowMs: number = Date.now()): string {
  return new Date(nowMs + nyOffsetMs(nowMs)).toISOString().slice(0, 10);
}

/**
 * A date the picker can actually open: a weekend moves back to its Friday, and
 * a day whose window has not begun yet moves back to the last one that has.
 */
export function toTradingDay(date: string, nowMs: number = Date.now()): string {
  let d = isTradingDay(date) ? date : shiftTradingDay(date, -1);
  while (sessionWindow(d).start > nowMs / 1000) d = shiftTradingDay(d, -1);
  return d;
}

/** The most recent weekday whose window has fully closed — the default pick. */
export function lastCompletedTradingDay(nowMs: number = Date.now()): string {
  let d = toTradingDay(nyToday(nowMs), nowMs);
  while (sessionWindow(d).end > nowMs / 1000) d = shiftTradingDay(d, -1);
  return d;
}

/**
 * Where the playhead starts: the last bar that **opens before** the window, so
 * the chart shows everything up to 08:30 and the first step reveals the 08:30
 * bar. -1 when the data does not reach back that far.
 */
export function sessionStartIndex(
  candles: readonly { time: number }[],
  windowStart: number,
): number {
  let idx = -1;
  for (let i = 0; i < candles.length; i++) {
    if (candles[i].time < windowStart) idx = i;
    else break;
  }
  return idx;
}

/**
 * The playhead on a new timeframe that reveals no more than the old one did:
 * the last bar whose **close** is at or before `revealedUntil` (the close of
 * the bar the old playhead was on). Switching 5m → 15m therefore never shows
 * the rest of a 15m bar the 5m replay had not reached yet.
 */
export function indexForRevealedUntil(
  candles: readonly { time: number }[],
  tfSec: number,
  revealedUntil: number,
): number {
  let idx = -1;
  for (let i = 0; i < candles.length; i++) {
    if (candles[i].time + tfSec <= revealedUntil) idx = i;
    else break;
  }
  return idx;
}

const DAY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "Tue, Nov 12, 2026" — for the toolbar. */
export function formatSessionDay(date: string): string {
  const [y, m, d] = parseDate(date);
  return DAY_FMT.format(new Date(Date.UTC(y, m - 1, d)));
}

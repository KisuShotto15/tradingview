/**
 * Repairs two glitches in Yahoo's intraday bars for US stocks.
 *
 * 1. **A zero-volume bar followed by the session's running total.** A few
 *    times a day Yahoo reports a bar with volume 0, and the bar after it
 *    carries the cumulative volume since the open (QQQ 5m, 2026-12-03 12:05
 *    New York: 19.5M against a median of ~370k). The total checks out: it is
 *    the bars already reported plus the two bars' own volume. Left in, every
 *    volume-weighted study jumps there, the VWAP and its bands most visibly.
 *    The excess over the session's earlier bars is split between the two.
 * 2. **A flat, empty bar stamped 16:00 New York**, the closing print, which
 *    TradingView does not draw as a bar of its own.
 *
 * Pure, so it is tested; the Yahoo route runs it on intraday intervals.
 */

export interface YahooBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A gap longer than this starts a new session. */
const SESSION_GAP_SEC = 3600;

const NY_HM = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
});

function isNyClose(timeSec: number): boolean {
  const parts = NY_HM.formatToParts(new Date(timeSec * 1000));
  const h = Number(parts.find((p) => p.type === "hour")?.value) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value);
  return h === 16 && m === 0;
}

/**
 * US session of a bar from its New York clock time. Read from the bar, not
 * from Yahoo's `currentTradingPeriod`, which already points at the next day
 * overnight and would call last evening's post-market bar "pre".
 */
export function nySession(timeSec: number): "pre" | "regular" | "post" {
  const parts = NY_HM.formatToParts(new Date(timeSec * 1000));
  const h = Number(parts.find((p) => p.type === "hour")?.value) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value);
  const mins = h * 60 + m;
  return mins < 9 * 60 + 30 ? "pre" : mins >= 16 * 60 ? "post" : "regular";
}

export function cleanYahooIntraday<T extends YahooBar>(bars: T[]): T[] {
  const out = bars.map((b) => ({ ...b }));

  // 1. Running totals after a zero-volume bar.
  let sessionStart = 0;
  let cum = 0;
  for (let i = 0; i < out.length; i++) {
    if (i > 0 && out[i].time - out[i - 1].time > SESSION_GAP_SEC) {
      sessionStart = i;
      cum = 0;
    }
    const next = out[i + 1];
    const sameSession = next && next.time - out[i].time <= SESSION_GAP_SEC;
    if (
      out[i].volume === 0 &&
      sameSession &&
      i > sessionStart &&
      cum > 0 &&
      next.volume >= cum
    ) {
      const pair = next.volume - cum;
      out[i].volume = pair / 2;
      next.volume = pair / 2;
    }
    cum += out[i].volume;
  }

  // 2. The 16:00 closing print.
  return out.filter((b, i) => {
    const flat = b.open === b.high && b.high === b.low && b.low === b.close;
    if (!(b.volume === 0 && flat && isNyClose(b.time))) return true;
    // Only the last bar of its session; a 16:00 bar mid-session is real.
    const next = out[i + 1];
    return next !== undefined && next.time - b.time <= SESSION_GAP_SEC;
  });
}

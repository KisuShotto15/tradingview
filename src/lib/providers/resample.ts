/**
 * Yahoo has no 3m, 2h, 4h, 6h, 8h, 12h or 3d bars, and the proxy used to hand
 * back the nearest interval it did have — a 4h stock chart drew 1h candles,
 * a 12h one daily candles — while everything else on the chart (countdown,
 * drawings, alerts) assumed the timeframe asked for. These build the asked
 * interval from a finer one.
 *
 * Intraday bars are anchored to the **session**, as TradingView anchors a
 * stock's 4h bars to the 09:30 open (09:30–13:30, 13:30–16:00): a session
 * starts wherever the gap between two source bars exceeds the source
 * interval (overnight, a weekend, a futures maintenance break), and buckets
 * run from its first bar. Multi-day bars are anchored to the epoch, as
 * exchanges anchor 3d candles.
 */

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isFinal: boolean;
}

export function resampleSession(bars: Bar[], baseSec: number, targetSec: number): Bar[] {
  if (targetSec <= baseSec || bars.length === 0) return bars;
  const out: Bar[] = [];
  let sessionStart = bars[0].time;
  let bucketStart = -1;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (i > 0 && b.time - bars[i - 1].time > baseSec * 1.5) sessionStart = b.time;
    const start = sessionStart + Math.floor((b.time - sessionStart) / targetSec) * targetSec;
    push(out, b, start, start === bucketStart);
    bucketStart = start;
  }
  return out;
}

export function resampleEpoch(bars: Bar[], targetSec: number): Bar[] {
  const out: Bar[] = [];
  let bucketStart = -1;
  for (const b of bars) {
    const start = Math.floor(b.time / targetSec) * targetSec;
    push(out, b, start, start === bucketStart);
    bucketStart = start;
  }
  return out;
}

function push(out: Bar[], b: Bar, start: number, sameBucket: boolean) {
  const last = out[out.length - 1];
  if (sameBucket && last) {
    last.high = Math.max(last.high, b.high);
    last.low = Math.min(last.low, b.low);
    last.close = b.close;
    last.volume += b.volume;
    last.isFinal = b.isFinal;
  } else {
    out.push({ ...b, time: start });
  }
}

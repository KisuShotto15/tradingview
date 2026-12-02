import type { Candle } from "@/lib/binance/types";
import { stochRsi } from "@/lib/indicators/stochrsi";
import { vwapBands } from "@/lib/indicators/vwap";

/**
 * What the chart says at the moment of entry, in the shape the journal reads from
 * a trade's `signal` (same keys as its terminal ticket: `sigma`, `rsi6`, `stoch_*`,
 * `band_width_pct`). It is recorded, never used to decide anything: the strategy is
 * discretionary and the journal only measures which conditions went with which result.
 *
 * Uses only candles up to and including the entry candle.
 */
export interface EntryContext {
  price: number;
  vwap: number;
  sd: number;
  /** (price − vwap) / sd; sign says which side of the VWAP. */
  sigma: number;
  rsi6: number | null;
  stoch_k: number | null;
  stoch_d: number | null;
  stoch_cross: "up" | "down" | null;
  /** Distance between the 3rd bands as % of the VWAP (the 1.5 % rule). */
  band_width_pct: number | null;
}

/**
 * Wilder RSI of the last bar, written the way the journal's `indicators.js` does:
 * a window with no losses is exactly 100 (the chart's own `rsi()` returns 99.0099
 * there), so the number recorded here matches what the journal's ticket would show.
 */
function rsiLast(closes: number[], len: number): number | null {
  if (closes.length <= len) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= len; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= len; loss /= len;
  for (let i = len + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (len - 1) + Math.max(d, 0)) / len;
    loss = (loss * (len - 1) + Math.max(-d, 0)) / len;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

/** Enough bars for the NY session anchor and the oscillators' warm-up. */
const LOOKBACK = 2000;

export function entryContext(candles: Candle[], index: number): EntryContext | null {
  if (index < 0 || index >= candles.length) return null;
  const win = candles.slice(Math.max(0, index - LOOKBACK + 1), index + 1);
  const last = win[win.length - 1];
  const band = vwapBands(win, "ny")[win.length - 1];
  if (!band) return null;

  const at = <T extends { time: number }>(pts: T[], k: number): T | undefined => {
    const p = pts[pts.length - 1 - k];
    return p && p.time === win[win.length - 1 - k]?.time ? p : undefined;
  };

  const st = stochRsi(win);
  const k0 = at(st, 0), k1 = at(st, 1);
  let cross: "up" | "down" | null = null;
  if (k0 && k1) {
    if (k1.k <= k1.d && k0.k > k0.d) cross = "up";
    if (k1.k >= k1.d && k0.k < k0.d) cross = "down";
  }

  return {
    price: last.close,
    vwap: band.vwap,
    sd: band.sd,
    sigma: band.sd > 0 ? (last.close - band.vwap) / band.sd : 0,
    rsi6: rsiLast(win.map((k) => k.close), 6),
    stoch_k: k0 ? k0.k : null,
    stoch_d: k0 ? k0.d : null,
    stoch_cross: cross,
    band_width_pct: band.vwap > 0 ? +((6 * band.sd) / band.vwap * 100).toFixed(2) : null,
  };
}

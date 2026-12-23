import type { Candle } from "@/lib/binance/types";

/** Bars the newest candle may move by and still count as the same stretch of time. */
const NEAR_BARS = 3;

/**
 * Whether `next` puts the chart on another date than `held`: its newest bar is
 * more than a few bars away. Replay stepping and live refetches are not jumps.
 */
export function isDataJump(held: Candle[], next: Candle[], stepSec: number): boolean {
  if (!held.length || !next.length) return true;
  return Math.abs(next[next.length - 1].time - held[held.length - 1].time) > NEAR_BARS * stepSec;
}

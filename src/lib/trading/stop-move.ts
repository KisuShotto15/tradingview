/**
 * The journal keeps a stop on every position and only lets it move toward
 * less risk: up for a long, down for a short. The gateway refuses anything
 * else, so the chart holds a dragged stop at its current level instead of
 * letting it be dropped somewhere it will bounce back from.
 */
export function clampStop(isLong: boolean, current: number | null, next: number): number {
  if (current === null || !(current > 0)) return next;
  return isLong ? Math.max(next, current) : Math.min(next, current);
}

/** True when `next` would move the stop away from the price (more risk). */
export function widensStop(isLong: boolean, current: number | null, next: number): boolean {
  if (current === null || !(current > 0)) return false;
  return isLong ? next < current - 1e-12 : next > current + 1e-12;
}

export const STOP_ONLY_TIGHTENS = "A stop can only move toward less risk, never further away.";

/**
 * Where a held, dragged wheel sits, as a fractional index: the finger's
 * vertical travel moves it one value per `stepPx`, up = next (a negative
 * `dy`), down = previous. The wheel drawn while the chip is held follows this
 * position 1:1, so the values slide under the finger instead of jumping.
 *
 * Past either end it gives way with resistance and never more than half a
 * step (a rubber band), so the end of the list is felt rather than hit, and
 * the value under the finger (`wheelIndexAt`) is still the last one.
 * Clamped rather than wrapped: a wheel that jumps from its last value back to
 * its first mid-drag reads as a glitch, not a feature.
 */
export function wheelPos(startIdx: number, dy: number, len: number, stepPx: number): number {
  if (len <= 0) return 0;
  const raw = startIdx - dy / stepPx;
  const max = len - 1;
  const band = (over: number) => (0.5 * over) / (1 + over);
  if (raw < 0) return -band(-raw);
  if (raw > max) return max + band(raw - max);
  return raw;
}

/** The value a wheel position selects: the nearest one, clamped to the list. */
export function wheelIndexAt(pos: number, len: number): number {
  if (len <= 0) return 0;
  return Math.min(len - 1, Math.max(0, Math.round(pos)));
}

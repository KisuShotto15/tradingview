/**
 * Eased auto scale.
 *
 * With auto scale on, lightweight-charts fits the price axis to the visible
 * bars on every recalculation, so each zoom or pan step made the axis jump.
 * Each series' autoscale provider is routed through `stepSmoothRange`, which
 * eases what it reports from the range it showed last to the new one. The
 * scale is the union of what its series report, and a union of ranges that
 * each move continuously moves continuously too, so the whole axis glides.
 *
 * Pure so it can be tested; `smoothAutoscale.ts` wires it into the chart.
 */

export interface AutoscaleRange {
  minValue: number;
  maxValue: number;
}

export interface SmoothRangeState {
  /** Where the current animation started. */
  from: AutoscaleRange | null;
  /** Where it is heading: the latest range the series asked for. */
  to: AutoscaleRange | null;
  /** What was reported last. */
  shown: AutoscaleRange | null;
  start: number;
}

/** Long enough to read as motion, short enough not to feel like lag. */
export const SMOOTH_AUTOSCALE_MS = 180;

export function newSmoothRangeState(): SmoothRangeState {
  return { from: null, to: null, shown: null, start: 0 };
}

function sameRange(a: AutoscaleRange, b: AutoscaleRange): boolean {
  const eps = Math.max(Math.abs(a.maxValue - a.minValue), Math.abs(a.maxValue)) * 1e-9;
  return Math.abs(a.minValue - b.minValue) <= eps && Math.abs(a.maxValue - b.maxValue) <= eps;
}

const finite = (r: AutoscaleRange) => Number.isFinite(r.minValue) && Number.isFinite(r.maxValue);

function lerp(a: number, b: number, k: number, log: boolean): number {
  if (log && a > 0 && b > 0) return Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k);
  return a + (b - a) * k;
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Advance one series' eased range to `now` and say whether it is still
 * moving. `snap` jumps straight to the target (a new symbol, the scale handed
 * back to auto); so does a target that does not overlap what is shown, which
 * is a different market, not a zoom.
 */
export function stepSmoothRange(
  state: SmoothRangeState,
  target: AutoscaleRange | null,
  now: number,
  opts: { duration: number; log: () => boolean; snap?: boolean },
): { range: AutoscaleRange | null; animating: boolean } {
  if (target === null || !finite(target)) {
    state.from = state.to = state.shown = null;
    return { range: target, animating: false };
  }
  const shown = state.shown;
  if (
    opts.snap ||
    opts.duration <= 0 ||
    shown === null ||
    target.minValue > shown.maxValue ||
    target.maxValue < shown.minValue
  ) {
    state.from = state.to = state.shown = target;
    return { range: target, animating: false };
  }
  if (state.to === null || !sameRange(state.to, target)) {
    state.from = shown;
    state.to = target;
    state.start = now;
  }
  const t = (now - state.start) / opts.duration;
  if (t >= 1 || state.from === null) {
    state.shown = state.to;
    return { range: state.to, animating: false };
  }
  const k = easeOutCubic(Math.max(0, t));
  const log = opts.log();
  const from = state.from;
  const to = state.to!;
  state.shown = {
    minValue: lerp(from.minValue, to.minValue, k, log),
    maxValue: lerp(from.maxValue, to.maxValue, k, log),
  };
  return { range: state.shown, animating: true };
}

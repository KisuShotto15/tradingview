import type { ISeriesApi } from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import { snapToLevels, type SnapStrength } from "@/lib/chart/snap";
import { useChartStore } from "@/lib/store/chart-store";
import { useDrawingsStore } from "@/lib/store/drawings-store";

/**
 * How far, in CSS pixels, the weak magnet reaches beyond the thing it snaps
 * to — TradingView's "when you are drawing near them", given a number.
 *
 * It is measured from a drawing's level, which has no thickness, but from a
 * candle's whole high–low span, so a pointer anywhere on the candle grabs it
 * and this only decides how far *outside* one the pull still works. That
 * distinction is the difference between a magnet that feels dead and one that
 * feels right: measured from the levels, aiming at the middle of a long wick
 * was too far from both ends to snap to either.
 *
 * The strong magnet ignores it inside a bar's column — for the candle and
 * for every other level there alike, so that the target is always simply the
 * nearest one and never jumps between a near level and a far one. Outside a
 * column the reach applies again, whichever strength is set. See
 * `MagnetStrength` and `snapToLevels`.
 *
 * A coarse pointer gets more room, because a fingertip both aims worse and
 * hides the level it is aiming at.
 */
export const MAGNET_RADIUS_PX = { fine: 30, coarse: 44 };

/** The reach for the pointer currently in use. */
function reachPx(): number {
  if (typeof window === "undefined" || !window.matchMedia) return MAGNET_RADIUS_PX.fine;
  return window.matchMedia("(pointer: coarse)").matches
    ? MAGNET_RADIUS_PX.coarse
    : MAGNET_RADIUS_PX.fine;
}

/**
 * The magnet's reach expressed in price, at the series' current scale.
 *
 * Measured locally around `y` rather than from the whole visible range, so it
 * stays correct on a logarithmic scale, where price per pixel is not constant.
 * Returns undefined when the series cannot answer (no data yet, or `y` outside
 * the pane), which leaves the drawings' levels unbounded — better than
 * snapping to nothing at all.
 */
export function magnetRadius(
  series: ISeriesApi<"Candlestick"> | null,
  y: number,
): number | undefined {
  if (!series) return undefined;
  const a = series.coordinateToPrice(y);
  const b = series.coordinateToPrice(y + reachPx());
  if (a === null || b === null) return undefined;
  const d = Math.abs((a as number) - (b as number));
  return Number.isFinite(d) && d > 0 ? d : undefined;
}

/**
 * The magnet, as every chart interaction should call it: snaps to the open,
 * high, low or close of the bar under the cursor — the candles and nothing
 * else. It used to pull to other drawings' levels (fib ladders, channel
 * rails, a position's entry/stop/target) and to the price pane's EMA/VWAP
 * lines as well; the user asked for the candles only, so neither is offered
 * as a candidate any more. `snapToLevels` keeps its drawing/extra parameters
 * for its tests, and is simply handed none.
 *
 * `excludeId` is kept for the call sites' sake; with no drawing levels in
 * play there is nothing for it to exclude.
 */
export function magnetSnap(
  price: number,
  time: number,
  candles: Candle[],
  _excludeId?: string,
  maxDistance?: number,
  strength: SnapStrength = "weak",
): number | null {
  return snapToLevels(price, time, candles, [], undefined, maxDistance, strength, []);
}

/** Convenience for drag handlers: the drawing under the drag is the selected one. */
export function magnetSnapDragging(
  price: number,
  time: number,
  candles: Candle[],
  maxDistance?: number,
  strength: SnapStrength = "weak",
): number | null {
  return magnetSnap(
    price,
    time,
    candles,
    useDrawingsStore.getState().selectedId ?? undefined,
    maxDistance,
    strength,
  );
}

/** What a modifier key says about the magnet; any event with the two flags. */
export interface MagnetModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/**
 * What the magnet should do for this gesture: whether it is on at all, and how
 * hard it pulls.
 *
 * Ctrl/Cmd **inverts** the setting, which is TradingView's rule and not the
 * `||` every call site used to spell out: "You can temporarily turn the strong
 * magnet feature on by [...] holding CTRL/Command", and "if the magnet mode is
 * on you can temporarily turn it off by holding CTRL/Command". So the modifier
 * is how you get the other behaviour for one gesture without going to the
 * toolbar, in both directions. The one it summons is `hold`: the strong pull
 * on the candles alone, which does not let go above the high or below the low.
 *
 * Every snap call site asks this, so the rule lives in one place; a handler
 * that reimplements `ctrlKey || magnetMode` loses the "off" half of it.
 */
export function magnetFor(
  ev?: MagnetModifiers | null,
  opts: { release?: boolean } = {},
): {
  on: boolean;
  strength: SnapStrength;
} {
  const held = Boolean(ev?.ctrlKey || ev?.metaKey);
  const { magnetMode, magnetStrength } = useChartStore.getState();
  if (magnetMode) {
    /*
     * The strong magnet *placing* a point (or dragging one anchor) holds on to
     * the bar's column however far above the high or below the low the aim
     * is — "regardless of the distance", as TradingView words it. Its release
     * at the outermost level (`snapToLevels`) belongs only to moving a whole
     * line by its body, where pinning it to the high made the pane above
     * unreachable; applied to placement as well, aiming a phone's cursor above
     * or below a candle left the point loose, reported as "the magnet does not
     * work on mobile".
     */
    const strength = magnetStrength === "strong" && !opts.release ? "hold" : magnetStrength;
    return { on: !held, strength };
  }
  // Summoned with the key: candles only, no release (`SnapStrength`).
  return { on: held, strength: "hold" };
}

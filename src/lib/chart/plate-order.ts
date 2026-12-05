/**
 * Geometry of the last-price plate (`BarCountdown`) on the price axis, and
 * whether another axis label would sit under it.
 *
 * The plate is HTML over lightweight-charts' canvas. Its first line covers the
 * series' own last-value label; its extra lines (change, countdown) are given
 * room by invisible "reserved" labels a hair below the last price, which the
 * library's label stacking pushes down one label height each.
 *
 * That stacking is not a reliable fence for a label right beside the plate.
 * The library splits labels into "push up" and "push down" groups at the last
 * value of the *first series added to the scale*, which is not necessarily the
 * candles; and a label tied with the last price lands on either side. The
 * High/Low lines are the label most often in that spot — the live bar is
 * usually the one making the extreme, with the close on it — and as the price
 * ticked on and off the low, the Low label jumped from above the plate to
 * under it and back. So a High/Low label that would overlap the plate is
 * simply not shown: its line stays, and the plate already reads that price.
 */

/** Height of the plate's first line, the axis label it covers (12px font + padding). */
export const PLATE_FIRST_H = 17;
/** Height of each further plate line. */
export const PLATE_LINE_H = 15;
/** Where `BarCountdown` puts its reserved labels, below the last price. */
export const RESERVED_OFFSET_PX = 0.05;

/** The plate's height for `lines` lines. */
export function plateHeight(lines: number): number {
  return PLATE_FIRST_H + PLATE_LINE_H * Math.max(0, lines - 1);
}

/**
 * Whether an axis label centred at `y` would overlap a plate of `lines` lines
 * whose first line is centred on `closeY`. Pane coordinates, y grows down.
 */
export function overlapsPlate(y: number, closeY: number, lines: number): boolean {
  if (!Number.isFinite(y) || !Number.isFinite(closeY) || lines <= 0) return false;
  const top = closeY - PLATE_FIRST_H / 2;
  const bottom = top + plateHeight(lines);
  const half = PLATE_FIRST_H / 2;
  return y + half > top && y - half < bottom;
}

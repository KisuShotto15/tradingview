/**
 * Geometry of the last-price plate (`BarCountdown`) on the price axis, and
 * where a High/Low label goes when it would land on the plate.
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
 * under it and back. A native label cannot be moved without changing the
 * price it prints, so when a High/Low label would overlap the plate its native
 * label is switched off and the chart draws the same tag itself, against the
 * plate: the Low under it, the High over it (`tagTopBeside`).
 */

/** Height of the plate's first line, the axis label it covers (12px font + padding). */
export const PLATE_FIRST_H = 17;
/** Height of each further plate line. */
export const PLATE_LINE_H = 15;
/** Where `BarCountdown` puts its reserved labels, below the last price. */
export const RESERVED_OFFSET_PX = 0.05;
/** Height of a native axis label, and so of the tag drawn in its place. */
export const TAG_H = PLATE_FIRST_H;

/** The plate's height for `lines` lines. */
export function plateHeight(lines: number): number {
  return PLATE_FIRST_H + PLATE_LINE_H * Math.max(0, lines - 1);
}

/**
 * Where the plate's top edge lands: its first line centred on the price, the
 * way the native label under it is, and the rest hanging below — clamped
 * inside the pane, where the native label clamps too.
 */
export function plateTop(y: number, paneHeight: number, lines: number): number {
  const h = plateHeight(lines);
  let top = y - PLATE_FIRST_H / 2;
  if (top + h > paneHeight) top = paneHeight - h;
  if (top < 0) top = 0;
  return top;
}

/**
 * Whether an axis label centred at `y` would overlap a plate of `lines` lines
 * for a last price at `closeY`, in a pane `paneHeight` tall. Pane
 * coordinates, y grows down.
 */
export function overlapsPlate(y: number, closeY: number, lines: number, paneHeight: number): boolean {
  if (!Number.isFinite(y) || !Number.isFinite(closeY) || lines <= 0) return false;
  const top = plateTop(closeY, paneHeight, lines);
  const bottom = top + plateHeight(lines);
  const half = TAG_H / 2;
  return y + half > top && y - half < bottom;
}

/**
 * Top edge for a tag drawn against the plate: under it for the Low, over it
 * for the High — or the other side when that one would leave the room there
 * is. `room` is how far down a tag may go, which can be past the pane: with
 * the plate at the pane's bottom the Low still belongs under it, over the time
 * axis or the next pane's top, rather than jumping above it.
 */
export function tagTopBeside(
  side: "above" | "below",
  closeY: number,
  lines: number,
  paneHeight: number,
  room: number = paneHeight,
): number {
  const top = plateTop(closeY, paneHeight, lines);
  const below = top + plateHeight(lines);
  const above = top - TAG_H;
  if (side === "below") return below + TAG_H <= room || above < 0 ? below : above;
  return above >= 0 || below + TAG_H > room ? above : below;
}

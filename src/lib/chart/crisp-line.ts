/**
 * Horizontal SVG lines drawn the way lightweight-charts draws a price line, so
 * the two land on the same device pixels.
 *
 * A trade's levels are drawn twice: the native price line (1px, full width,
 * crisp) and an SVG line from the left edge up to the level's label. The SVG
 * one used to be 1.2-1.6px wide at whatever fractional y the price mapped to,
 * so it was antialiased across two or three pixel rows and sat half a pixel
 * off the native line — the level looked thicker left of its label than right
 * of it. lightweight-charts rounds y to a device pixel and strokes
 * `floor(width * ratio)` device pixels, centred on the pixel when that count
 * is odd; doing the same here makes the SVG line cover exactly the native
 * line's pixels.
 */
export function crispHLine(
  y: number,
  width = 1,
  ratio: number = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
): { y: number; strokeWidth: number } {
  const r = ratio > 0 ? ratio : 1;
  const device = Math.max(1, Math.floor(width * r));
  const row = Math.round(y * r);
  const centre = row + (device % 2 ? 0.5 : 0);
  return { y: centre / r, strokeWidth: device / r };
}

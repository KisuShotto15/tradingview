/** A point in container pixels. */
export interface Px {
  x: number;
  y: number;
}

/**
 * Chaikin corner-cutting smoothing. Each iteration replaces every segment AB
 * with Q = 0.75·A + 0.25·B and R = 0.25·A + 0.75·B; after a few the point
 * cloud reads as a smooth curve. The end points are kept.
 */
export function chaikin(pts: Px[], iters = 3): Px[] {
  let r = pts;
  for (let n = 0; n < iters; n++) {
    if (r.length < 3) break;
    const next: Px[] = [r[0]];
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    next.push(r[r.length - 1]);
    r = next;
  }
  return r;
}

/** SVG path data through the points (straight segments; smooth first). */
export function ptsToD(pixels: Px[]): string {
  if (pixels.length < 2) return "";
  return "M " + pixels[0].x.toFixed(1) + " " + pixels[0].y.toFixed(1) +
    pixels.slice(1).map((p) => ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
}

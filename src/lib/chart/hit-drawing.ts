/**
 * Which drawing is under a point, found from the geometry of its hit shapes.
 *
 * On a touch screen the drawings' hit areas are switched off while a drawing
 * is not selected (`DrawingsLayer`), so that a finger dragging across one pans
 * the chart instead of being swallowed by it. A tap still has to select, and
 * with the hit areas inert the browser can no longer say what was tapped, so
 * the chart's tap handler asks here instead. `isPointInFill` / `isPointInStroke`
 * are pure geometry and ignore `pointer-events`, which is why this works on
 * shapes the browser would never hit-test.
 *
 * DOM only, so it is covered by the touch probes rather than a unit test.
 */
export function drawingIdAtPoint(root: Element, clientX: number, clientY: number): string | null {
  const groups = root.querySelectorAll<SVGGElement>("[data-drawing-id]");
  // Later drawings are painted on top, so they win.
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    const hits = g.querySelectorAll<SVGElement>(".drawing-hit");
    for (const el of hits) {
      if (hitsShape(el, clientX, clientY)) return g.getAttribute("data-drawing-id");
    }
  }
  return null;
}

function hitsShape(el: SVGElement, clientX: number, clientY: number): boolean {
  const geom = el as Partial<SVGGeometryElement>;
  if (typeof geom.isPointInFill === "function" && typeof geom.isPointInStroke === "function") {
    const ctm = (el as SVGGraphicsElement).getScreenCTM();
    if (!ctm) return false;
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return geom.isPointInFill(pt) || geom.isPointInStroke(pt);
  }
  // Text and groups have no geometry to test; their box will do.
  const r = el.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

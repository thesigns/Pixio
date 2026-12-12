import type { Bitmap } from '../core/bitmap';

/** A lattice point; x to the right, y up, in pixels. */
export interface Point {
  x: number;
  y: number;
}

/** A closed contour of on-curve corner points. Outer contours are clockwise (y up). */
export type Contour = Point[];

const key = (x: number, y: number): number => y * 0x10000 + x;

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  used: boolean;
}

/**
 * Traces the boundary of the on-pixels as non-overlapping contours.
 *
 * Every pixel boundary that separates an on-pixel from an off-pixel becomes a unit
 * edge oriented with the filled area on its right, so outer contours run clockwise
 * and holes counter-clockwise, as TrueType expects. Edges are linked into loops;
 * where two pixels touch only at a corner, the right turn is taken, which keeps them
 * as separate contours sharing a point. Collinear points are merged.
 *
 * Coordinates are lattice points with y up: the bottom-left corner of the bitmap is
 * (0, 0) and pixel (x, row) covers [x, x+1] × [h-1-row, h-row].
 */
export function traceBitmap(bitmap: Bitmap): Contour[] {
  const { width: w, height: h, data } = bitmap;
  const on = (x: number, row: number): boolean =>
    x >= 0 && x < w && row >= 0 && row < h && data[row * w + x] === 1;

  const edges: Edge[] = [];
  const outgoing = new Map<number, Edge[]>();
  const add = (x0: number, y0: number, x1: number, y1: number): void => {
    const edge = { x0, y0, x1, y1, used: false };
    edges.push(edge);
    const k = key(x0, y0);
    const list = outgoing.get(k);
    if (list) list.push(edge);
    else outgoing.set(k, [edge]);
  };

  for (let row = 0; row < h; row++) {
    const b = h - 1 - row; // bottom y of the pixel
    for (let x = 0; x < w; x++) {
      if (!on(x, row)) continue;
      if (!on(x - 1, row)) add(x, b, x, b + 1); // left edge, going up
      if (!on(x, row - 1)) add(x, b + 1, x + 1, b + 1); // top edge, going right
      if (!on(x + 1, row)) add(x + 1, b + 1, x + 1, b); // right edge, going down
      if (!on(x, row + 1)) add(x + 1, b, x, b); // bottom edge, going left
    }
  }

  const contours: Contour[] = [];
  for (const start of edges) {
    if (start.used) continue;
    const points: Point[] = [];
    let edge = start;
    for (;;) {
      edge.used = true;
      points.push({ x: edge.x0, y: edge.y0 });
      const dx = edge.x1 - edge.x0;
      const dy = edge.y1 - edge.y0;
      const candidates = outgoing.get(key(edge.x1, edge.y1))!.filter((e) => !e.used || e === start);
      if (candidates.length === 0) break;
      // Prefer the right turn, then straight on, then the left turn.
      const rank = (e: Edge): number => {
        const ex = e.x1 - e.x0;
        const ey = e.y1 - e.y0;
        if (ex === dy && ey === -dx) return 0; // right
        if (ex === dx && ey === dy) return 1; // straight
        return 2; // left
      };
      const next = candidates.reduce((best, e) => (rank(e) < rank(best) ? e : best));
      if (next === start) break;
      edge = next;
    }
    contours.push(mergeCollinear(points));
  }
  return contours;
}

/** Drops points that lie on a straight line between their neighbors. */
function mergeCollinear(points: Point[]): Contour {
  const n = points.length;
  const result: Point[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]!;
    const point = points[i]!;
    const next = points[(i + 1) % n]!;
    const cross = (point.x - prev.x) * (next.y - point.y) - (point.y - prev.y) * (next.x - point.x);
    if (cross !== 0) result.push(point);
  }
  return result;
}

/** Signed area (positive = counter-clockwise, y up). */
export function contourArea(contour: Contour): number {
  let area = 0;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i]!;
    const b = contour[(i + 1) % contour.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

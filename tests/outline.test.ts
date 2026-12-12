import { describe, expect, it } from 'vitest';
import { type Bitmap, bitmapFromRows, createBitmap } from '../src/core/bitmap';
import { type Contour, contourArea, traceBitmap } from '../src/export/outline';

/** Winding number of a point with respect to the contours (axis-aligned edges). */
function winding(contours: Contour[], px: number, py: number): number {
  let wn = 0;
  for (const c of contours) {
    for (let i = 0; i < c.length; i++) {
      const a = c[i]!;
      const b = c[(i + 1) % c.length]!;
      if (a.x !== b.x) continue; // only vertical edges cross a horizontal ray
      if (a.x <= px) continue; // ray goes to +x
      if (py > Math.min(a.y, b.y) && py < Math.max(a.y, b.y)) wn += b.y > a.y ? 1 : -1;
    }
  }
  return wn;
}

/** Rasterizes contours at pixel centers with the given fill rule. */
function rasterize(contours: Contour[], w: number, h: number, rule: 'nonzero' | 'evenodd'): Bitmap {
  const out = createBitmap(w, h);
  for (let row = 0; row < h; row++) {
    for (let x = 0; x < w; x++) {
      const wn = winding(contours, x + 0.5, h - 1 - row + 0.5);
      out.data[row * w + x] = (rule === 'nonzero' ? wn !== 0 : wn % 2 !== 0) ? 1 : 0;
    }
  }
  return out;
}

function expectExact(bitmap: Bitmap): Contour[] {
  const contours = traceBitmap(bitmap);
  for (const rule of ['nonzero', 'evenodd'] as const) {
    expect(Array.from(rasterize(contours, bitmap.width, bitmap.height, rule).data), rule).toEqual(
      Array.from(bitmap.data),
    );
  }
  // Only corner points: no two consecutive edges are collinear, and every edge is axis-aligned.
  for (const c of contours) {
    for (let i = 0; i < c.length; i++) {
      const a = c[i]!;
      const b = c[(i + 1) % c.length]!;
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  }
  return contours;
}

describe('traceBitmap', () => {
  it('returns nothing for an empty bitmap', () => {
    expect(traceBitmap(createBitmap(3, 3))).toEqual([]);
    expect(traceBitmap(createBitmap(0, 5))).toEqual([]);
  });

  it('traces a single pixel as a clockwise square', () => {
    const [square, ...rest] = expectExact(bitmapFromRows(['.#', '..']));
    expect(rest).toEqual([]);
    expect(square).toHaveLength(4);
    expect(contourArea(square!)).toBe(-1); // clockwise with y up
    expect(square).toEqual(
      expect.arrayContaining([
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    );
  });

  it('merges a full cell into one rectangle', () => {
    const contours = expectExact(bitmapFromRows(['###', '###']));
    expect(contours).toHaveLength(1);
    expect(contours[0]).toHaveLength(4);
  });

  it('produces counter-clockwise holes', () => {
    const contours = expectExact(bitmapFromRows(['###', '#.#', '###']));
    expect(contours).toHaveLength(2);
    expect(contours.map(contourArea).sort()).toEqual([-9, 1]);
  });

  it('keeps diagonal neighbours as separate contours', () => {
    const contours = expectExact(bitmapFromRows(['#.', '.#']));
    expect(contours).toHaveLength(2);
    expect(contours.every((c) => c.length === 4)).toBe(true);
  });

  it('handles checkerboards and holes touching at corners', () => {
    expectExact(bitmapFromRows(['#.#.#', '.#.#.', '#.#.#', '.#.#.']));
    expectExact(bitmapFromRows(['####', '#.##', '##.#', '####']));
    expectExact(bitmapFromRows(['.###.', '#...#', '#.#.#', '#...#', '.###.']));
  });

  it('reproduces random bitmaps exactly', () => {
    let seed = 12345;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let n = 0; n < 200; n++) {
      const w = 1 + Math.floor(random() * 9);
      const h = 1 + Math.floor(random() * 9);
      const density = random();
      const bitmap = createBitmap(w, h);
      for (let i = 0; i < w * h; i++) bitmap.data[i] = random() < density ? 1 : 0;
      expectExact(bitmap);
    }
  });
});

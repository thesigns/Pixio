import { describe, expect, it } from 'vitest';
import {
  bitmapFromRows,
  bitmapToRows,
  bitmapsEqual,
  clearBitmap,
  contentBounds,
  createBitmap,
  extractRegion,
  flipHorizontal,
  flipVertical,
  floodFill,
  getPixel,
  invertBitmap,
  isEmpty,
  linePoints,
  pasteRegion,
  rectPoints,
  resizeBitmap,
  shiftBitmap,
  trimColumns,
  withPixels,
} from '../src/core/bitmap';

const rows = (b: Parameters<typeof bitmapToRows>[0]) => bitmapToRows(b);
const from = (...r: string[]) => bitmapFromRows(r);

describe('rows round trip', () => {
  it('parses and prints', () => {
    const b = from('.#.', '#.#');
    expect(b.width).toBe(3);
    expect(b.height).toBe(2);
    expect(getPixel(b, 1, 0)).toBe(1);
    expect(getPixel(b, 1, 1)).toBe(0);
    expect(rows(b)).toEqual(['.#.', '#.#']);
  });

  it('rejects ragged rows and bad characters', () => {
    expect(() => from('..', '...')).toThrow(/length/);
    expect(() => from('.x.')).toThrow(/Invalid pixel/);
  });

  it('rejects invalid sizes', () => {
    expect(() => createBitmap(-1, 2)).toThrow();
    expect(() => createBitmap(1.5, 2)).toThrow();
  });
});

describe('pixel access', () => {
  it('reads out of bounds as off', () => {
    const b = from('#');
    expect(getPixel(b, -1, 0)).toBe(0);
    expect(getPixel(b, 1, 0)).toBe(0);
  });

  it('withPixels is immutable and returns the same instance when unchanged', () => {
    const b = from('...');
    const c = withPixels(
      b,
      [
        [0, 0],
        [5, 5],
      ],
      1,
    );
    expect(rows(b)).toEqual(['...']);
    expect(rows(c)).toEqual(['#..']);
    expect(withPixels(c, [[0, 0]], 1)).toBe(c);
  });

  it('equality, emptiness, bounds', () => {
    expect(bitmapsEqual(from('.#'), from('.#'))).toBe(true);
    expect(bitmapsEqual(from('.#'), from('#.'))).toBe(false);
    expect(isEmpty(from('...'))).toBe(true);
    expect(contentBounds(from('....', '.#..', '..#.'))).toEqual({
      minX: 1,
      minY: 1,
      maxX: 2,
      maxY: 2,
    });
    expect(contentBounds(from('..'))).toBeNull();
  });
});

describe('transforms', () => {
  const b = from('#..', '.#.');

  it('resizes on each edge', () => {
    expect(rows(resizeBitmap(b, { left: 1 }))).toEqual(['.#..', '..#.']);
    expect(rows(resizeBitmap(b, { right: -1 }))).toEqual(['#.', '.#']);
    expect(rows(resizeBitmap(b, { top: 1, bottom: -1 }))).toEqual(['...', '#..']);
    expect(resizeBitmap(b, {})).toBe(b);
  });

  it('shifts with and without wrap', () => {
    expect(rows(shiftBitmap(b, 1, 0))).toEqual(['.#.', '..#']);
    expect(rows(shiftBitmap(b, -1, 0))).toEqual(['...', '#..']);
    expect(rows(shiftBitmap(b, -1, 0, true))).toEqual(['..#', '#..']);
    expect(rows(shiftBitmap(b, 0, 1, true))).toEqual(['.#.', '#..']);
  });

  it('flips, inverts, clears', () => {
    expect(rows(flipHorizontal(b))).toEqual(['..#', '.#.']);
    expect(rows(flipVertical(b))).toEqual(['.#.', '#..']);
    expect(rows(invertBitmap(b))).toEqual(['.##', '#.#']);
    expect(rows(clearBitmap(b))).toEqual(['...', '...']);
  });
});

describe('floodFill', () => {
  it('fills a 4-connected region only', () => {
    const b = from('.#..', '.#..', '#...');
    expect(rows(floodFill(b, 0, 0, 1))).toEqual(['##..', '##..', '#...']);
    // Diagonal neighbors are not connected: (0,2) does not join the right area.
    expect(rows(floodFill(b, 3, 0, 1))).toEqual(['.###', '.###', '####']);
  });

  it('returns the same bitmap when the target already has the value', () => {
    const b = from('#.');
    expect(floodFill(b, 0, 0, 1)).toBe(b);
    expect(floodFill(b, 9, 9, 1)).toBe(b);
  });
});

describe('shapes', () => {
  it('draws lines in all directions, inclusive', () => {
    expect(linePoints(0, 0, 3, 0)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    expect(linePoints(0, 0, 2, 2)).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(linePoints(2, 1, 0, 1)).toEqual([
      [2, 1],
      [1, 1],
      [0, 1],
    ]);
    expect(linePoints(1, 1, 1, 1)).toEqual([[1, 1]]);
  });

  it('draws rectangle outlines and fills', () => {
    const outline = withPixels(createBitmap(4, 3), rectPoints(3, 2, 0, 0, false), 1);
    expect(rows(outline)).toEqual(['####', '#..#', '####']);
    const filled = withPixels(createBitmap(3, 3), rectPoints(0, 0, 1, 1, true), 1);
    expect(rows(filled)).toEqual(['##.', '##.', '...']);
  });
});

describe('regions', () => {
  it('extracts with off-pixels outside the source', () => {
    expect(rows(extractRegion(from('#.', '.#'), 1, 1, 2, 2))).toEqual(['#.', '..']);
  });

  it('pastes in replace and over modes, clipped', () => {
    const base = from('###', '###');
    const region = from('.#');
    expect(rows(pasteRegion(base, region, 0, 0, 'replace'))).toEqual(['.##', '###']);
    expect(pasteRegion(base, region, 0, 0, 'over')).toBe(base);
    expect(rows(pasteRegion(from('...'), region, 2, 0, 'over'))).toEqual(['...']);
    expect(rows(pasteRegion(from('...'), region, 1, 0, 'over'))).toEqual(['..#']);
  });

  it('trims empty columns', () => {
    const trimmed = trimColumns(from('.#..', '..#.'));
    expect(rows(trimmed.bitmap)).toEqual(['#.', '.#']);
    expect(trimmed.removedLeft).toBe(1);
    const empty = trimColumns(from('...', '...'));
    expect(empty.bitmap.width).toBe(0);
    expect(empty.bitmap.height).toBe(2);
  });
});

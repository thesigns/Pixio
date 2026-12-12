/**
 * 1-bit bitmaps. Pixels are stored row-major, one byte per pixel (0 = off, 1 = on).
 * Bitmaps are treated as immutable: every operation returns a new bitmap
 * (or the same instance when nothing changes), which keeps undo snapshots cheap and safe.
 */
export interface Bitmap {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export type Point = readonly [x: number, y: number];

export const PIXEL_ON = '#';
export const PIXEL_OFF = '.';

function assertSize(width: number, height: number): void {
  if (!Number.isInteger(width) || width < 0 || !Number.isInteger(height) || height < 0) {
    throw new RangeError(`Invalid bitmap size ${width}×${height}`);
  }
}

export function createBitmap(width: number, height: number): Bitmap {
  assertSize(width, height);
  return { width, height, data: new Uint8Array(width * height) };
}

function fromData(width: number, height: number, data: Uint8Array): Bitmap {
  return { width, height, data };
}

/** Builds a bitmap from row strings of '.' (off) and '#' (on). */
export function bitmapFromRows(rows: readonly string[]): Bitmap {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const data = new Uint8Array(width * height);
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new RangeError(`Row ${y} has length ${row.length}, expected ${width}`);
    }
    for (let x = 0; x < width; x++) {
      const ch = row[x];
      if (ch === PIXEL_ON) data[y * width + x] = 1;
      else if (ch !== PIXEL_OFF)
        throw new RangeError(`Invalid pixel character "${ch}" in row ${y}`);
    }
  });
  return fromData(width, height, data);
}

export function bitmapToRows(bitmap: Bitmap): string[] {
  const rows: string[] = [];
  for (let y = 0; y < bitmap.height; y++) {
    let row = '';
    for (let x = 0; x < bitmap.width; x++) {
      row += bitmap.data[y * bitmap.width + x] ? PIXEL_ON : PIXEL_OFF;
    }
    rows.push(row);
  }
  return rows;
}

export function inBounds(bitmap: Bitmap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < bitmap.width && y < bitmap.height;
}

/** Returns 1 for an on-pixel; out-of-bounds coordinates read as off. */
export function getPixel(bitmap: Bitmap, x: number, y: number): 0 | 1 {
  if (!inBounds(bitmap, x, y)) return 0;
  return bitmap.data[y * bitmap.width + x] ? 1 : 0;
}

/** Sets the given points (out-of-bounds points are ignored). Returns the same bitmap if nothing changes. */
export function withPixels(bitmap: Bitmap, points: Iterable<Point>, value: 0 | 1): Bitmap {
  let data: Uint8Array | null = null;
  for (const [x, y] of points) {
    if (!inBounds(bitmap, x, y)) continue;
    const i = y * bitmap.width + x;
    if (bitmap.data[i] === value) continue;
    data ??= bitmap.data.slice();
    data[i] = value;
  }
  return data ? fromData(bitmap.width, bitmap.height, data) : bitmap;
}

export function bitmapsEqual(a: Bitmap, b: Bitmap): boolean {
  if (a === b) return true;
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

export function isEmpty(bitmap: Bitmap): boolean {
  return bitmap.data.every((v) => v === 0);
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of on-pixels (inclusive), or null for an empty bitmap. */
export function contentBounds(bitmap: Bitmap): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      if (!bitmap.data[y * bitmap.width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

export interface Edges {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

/**
 * Grows (positive) or shrinks (negative) each edge. Content stays in place
 * relative to the untouched edges; pixels cut off are lost.
 */
export function resizeBitmap(bitmap: Bitmap, edges: Edges): Bitmap {
  const left = edges.left ?? 0;
  const right = edges.right ?? 0;
  const top = edges.top ?? 0;
  const bottom = edges.bottom ?? 0;
  if (left === 0 && right === 0 && top === 0 && bottom === 0) return bitmap;
  const width = bitmap.width + left + right;
  const height = bitmap.height + top + bottom;
  const out = createBitmap(Math.max(0, width), Math.max(0, height));
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      out.data[y * out.width + x] = getPixel(bitmap, x - left, y - top);
    }
  }
  return out;
}

/** Moves content by (dx, dy). With `wrap`, pixels leaving one side re-enter on the other. */
export function shiftBitmap(bitmap: Bitmap, dx: number, dy: number, wrap = false): Bitmap {
  if ((dx === 0 && dy === 0) || bitmap.width === 0 || bitmap.height === 0) return bitmap;
  const { width, height } = bitmap;
  const out = createBitmap(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sx = x - dx;
      let sy = y - dy;
      if (wrap) {
        sx = ((sx % width) + width) % width;
        sy = ((sy % height) + height) % height;
      }
      out.data[y * width + x] = getPixel(bitmap, sx, sy);
    }
  }
  return out;
}

export function flipHorizontal(bitmap: Bitmap): Bitmap {
  const out = createBitmap(bitmap.width, bitmap.height);
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      out.data[y * bitmap.width + x] = getPixel(bitmap, bitmap.width - 1 - x, y);
    }
  }
  return out;
}

export function flipVertical(bitmap: Bitmap): Bitmap {
  const out = createBitmap(bitmap.width, bitmap.height);
  for (let y = 0; y < bitmap.height; y++) {
    const src = (bitmap.height - 1 - y) * bitmap.width;
    out.data.set(bitmap.data.subarray(src, src + bitmap.width), y * bitmap.width);
  }
  return out;
}

export function invertBitmap(bitmap: Bitmap): Bitmap {
  return fromData(
    bitmap.width,
    bitmap.height,
    bitmap.data.map((v) => (v ? 0 : 1)),
  );
}

export function clearBitmap(bitmap: Bitmap): Bitmap {
  return isEmpty(bitmap) ? bitmap : createBitmap(bitmap.width, bitmap.height);
}

/** 4-connected flood fill starting at (x, y). Returns the same bitmap if nothing changes. */
export function floodFill(bitmap: Bitmap, x: number, y: number, value: 0 | 1): Bitmap {
  if (!inBounds(bitmap, x, y) || getPixel(bitmap, x, y) === value) return bitmap;
  const { width, height } = bitmap;
  const data = bitmap.data.slice();
  const target = data[y * width + x];
  const stack: number[] = [y * width + x];
  while (stack.length > 0) {
    const i = stack.pop()!;
    if (data[i] !== target) continue;
    data[i] = value;
    const px = i % width;
    const py = (i - px) / width;
    if (px > 0) stack.push(i - 1);
    if (px < width - 1) stack.push(i + 1);
    if (py > 0) stack.push(i - width);
    if (py < height - 1) stack.push(i + width);
  }
  return fromData(width, height, data);
}

/** Integer points of a line from (x0, y0) to (x1, y1), inclusive (Bresenham). */
export function linePoints(x0: number, y0: number, x1: number, y1: number): Point[] {
  const points: Point[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    points.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return points;
}

/** Points of the rectangle spanned by two corners (inclusive), outline or filled. */
export function rectPoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean,
): Point[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const points: Point[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) points.push([x, y]);
    }
  }
  return points;
}

/** Copies a rectangular region; parts outside the source read as off. */
export function extractRegion(
  bitmap: Bitmap,
  x: number,
  y: number,
  width: number,
  height: number,
): Bitmap {
  const out = createBitmap(width, height);
  for (let ry = 0; ry < height; ry++) {
    for (let rx = 0; rx < width; rx++) {
      out.data[ry * width + rx] = getPixel(bitmap, x + rx, y + ry);
    }
  }
  return out;
}

/**
 * Draws `region` onto `bitmap` with its top-left corner at (x, y), clipped to the bitmap.
 * 'replace' copies off-pixels too; 'over' treats off-pixels as transparent.
 */
export function pasteRegion(
  bitmap: Bitmap,
  region: Bitmap,
  x: number,
  y: number,
  mode: 'replace' | 'over',
): Bitmap {
  const data = bitmap.data.slice();
  let changed = false;
  for (let ry = 0; ry < region.height; ry++) {
    for (let rx = 0; rx < region.width; rx++) {
      const tx = x + rx;
      const ty = y + ry;
      if (!inBounds(bitmap, tx, ty)) continue;
      const v = region.data[ry * region.width + rx] ?? 0;
      if (mode === 'over' && v === 0) continue;
      const i = ty * bitmap.width + tx;
      if (data[i] !== v) {
        data[i] = v;
        changed = true;
      }
    }
  }
  return changed ? fromData(bitmap.width, bitmap.height, data) : bitmap;
}

/** Removes empty columns on both sides. An empty bitmap becomes 0 columns wide. */
export function trimColumns(bitmap: Bitmap): { bitmap: Bitmap; removedLeft: number } {
  const bounds = contentBounds(bitmap);
  if (!bounds) return { bitmap: createBitmap(0, bitmap.height), removedLeft: 0 };
  const removedLeft = bounds.minX;
  const removedRight = bitmap.width - 1 - bounds.maxX;
  return {
    bitmap: resizeBitmap(bitmap, { left: -removedLeft, right: -removedRight }),
    removedLeft,
  };
}

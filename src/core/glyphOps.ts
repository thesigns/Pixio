import { type Bitmap, resizeBitmap, trimColumns } from './bitmap';
import { type Font, type Glyph, LIMITS, updateGlyph } from './font';

/** Replaces a glyph's bitmap (returns the same font if unchanged). */
export function setGlyphBitmap(font: Font, codepoint: number, bitmap: Bitmap): Font {
  return updateGlyph(font, codepoint, (glyph) =>
    glyph.bitmap === bitmap ? glyph : { ...glyph, bitmap },
  );
}

/** Largest bitmap width allowed for a glyph, given its left bearing. */
export function maxGlyphWidth(glyph: Glyph): number {
  return Math.min(LIMITS.glyphWidthMax, LIMITS.extentMax - glyph.leftBearing);
}

/**
 * Changes the number of columns on one side. Adding on the left shifts the content
 * right; removing on the left shifts it left. The origin and bearing stay put.
 * The result is clamped to 0..maxGlyphWidth.
 */
export function resizeGlyphColumns(glyph: Glyph, side: 'left' | 'right', delta: number): Glyph {
  const width = Math.min(maxGlyphWidth(glyph), Math.max(0, glyph.bitmap.width + delta));
  const actual = width - glyph.bitmap.width;
  if (actual === 0) return glyph;
  return { ...glyph, bitmap: resizeBitmap(glyph.bitmap, { [side]: actual }) };
}

/** Removes empty columns on both sides, moving the bearing so pixels keep their position. */
export function trimGlyph(glyph: Glyph): Glyph {
  const { bitmap, removedLeft } = trimColumns(glyph.bitmap);
  if (bitmap.width === glyph.bitmap.width) return glyph;
  return { ...glyph, bitmap, leftBearing: glyph.leftBearing + removedLeft };
}

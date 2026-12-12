import { type Bitmap, createBitmap } from './bitmap';
import type { Font, Glyph } from './font';
import { advanceWidth } from './metrics';
import { notdefBitmap, notdefWidth } from './notdef';

/** A glyph placed in a line of text. Missing characters use the `.notdef` box. */
export interface PlacedGlyph {
  codepoint: number;
  /** Null when the font has no glyph for the codepoint. */
  glyph: Glyph | null;
  bitmap: Bitmap;
  leftBearing: number;
  /** Pen position (glyph origin) in pixels from the line start. */
  x: number;
  advance: number;
  line: number;
}

export interface TextLayout {
  lines: PlacedGlyph[][];
  /** Horizontal pixel extent of all ink and advances: [minX, maxX). */
  minX: number;
  maxX: number;
  lineHeight: number;
}

const TAB_SPACES = 4;

/** Lays out text line by line with the font's advances (no kerning, no wrapping). */
export function layoutText(font: Font, text: string): TextLayout {
  const { metrics } = font;
  const notdef = notdefBitmap(metrics);
  const notdefAdvance =
    metrics.mode === 'monospace'
      ? metrics.monoAdvance
      : notdefWidth(metrics) + metrics.letterSpacing;
  const lines: PlacedGlyph[][] = [];
  let minX = 0;
  let maxX = 0;

  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((lineText, line) => {
      const placed: PlacedGlyph[] = [];
      let x = 0;
      const expanded = lineText.replace(/\t/g, ' '.repeat(TAB_SPACES));
      for (const ch of expanded) {
        const codepoint = ch.codePointAt(0)!;
        const glyph = font.glyphs.get(codepoint) ?? null;
        const item: PlacedGlyph = glyph
          ? {
              codepoint,
              glyph,
              bitmap: glyph.bitmap,
              leftBearing: glyph.leftBearing,
              x,
              advance: advanceWidth(metrics, glyph),
              line,
            }
          : {
              codepoint,
              glyph: null,
              bitmap: notdef,
              leftBearing: 0,
              x,
              advance: Math.max(0, notdefAdvance),
              line,
            };
        placed.push(item);
        minX = Math.min(minX, x + item.leftBearing);
        maxX = Math.max(maxX, x + item.leftBearing + item.bitmap.width, x + item.advance);
        x += item.advance;
      }
      lines.push(placed);
    });

  return { lines, minX, maxX, lineHeight: metrics.cellHeight };
}

export interface TextBitmap {
  bitmap: Bitmap;
  /** Bitmap x of the line start (pen x = 0). */
  originX: number;
  /** Bitmap y of the first line's top. */
  originY: number;
}

/** Renders a layout into a 1-bit bitmap with a margin around it. */
export function renderLayout(layout: TextLayout, margin = 2): TextBitmap {
  const width = Math.max(1, layout.maxX - layout.minX) + 2 * margin;
  const height = Math.max(1, layout.lines.length) * layout.lineHeight + 2 * margin;
  const bitmap = createBitmap(width, height);
  const originX = margin - layout.minX;
  const originY = margin;
  for (const line of layout.lines) {
    for (const item of line) {
      const left = originX + item.x + item.leftBearing;
      const top = originY + item.line * layout.lineHeight;
      const { width: bw, height: bh, data } = item.bitmap;
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          if (data[y * bw + x]) bitmap.data[(top + y) * width + left + x] = 1;
        }
      }
    }
  }
  return { bitmap, originX, originY };
}

/** Finds the placed glyph whose advance box contains the pen position (x, line). */
export function glyphAt(layout: TextLayout, x: number, line: number): PlacedGlyph | null {
  const items = layout.lines[line];
  if (!items) return null;
  return items.find((item) => x >= item.x && x < item.x + Math.max(1, item.advance)) ?? null;
}

/** Default text of the preview panel. */
export const DEFAULT_PREVIEW_TEXT =
  'The quick brown fox jumps over the lazy dog.\nZażółć gęślą jaźń 0123456789';

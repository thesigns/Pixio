import { describe, expect, it } from 'vitest';
import { bitmapFromRows, bitmapToRows } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph, setMetrics } from '../src/core/font';
import { notdefBitmap } from '../src/core/notdef';
import { glyphAt, layoutText, renderLayout } from '../src/core/textLayout';

const metrics = { cellHeight: 4, baseline: 1, xHeight: 2, capHeight: 3, letterSpacing: 1 };

function makeFont() {
  let font = createFont({ metrics, codepoints: [0x41, 0x42] });
  font = setGlyph(font, {
    ...getGlyph(font, 0x41)!,
    bitmap: bitmapFromRows(['.#.', '#.#', '###', '...']),
  });
  font = setGlyph(font, {
    ...getGlyph(font, 0x42)!,
    leftBearing: -1,
    bitmap: bitmapFromRows(['##', '##', '##', '..']),
  });
  return font;
}

describe('notdef', () => {
  it('is a hollow box from the baseline to the cap height', () => {
    expect(bitmapToRows(notdefBitmap({ ...createFont().metrics, ...metrics }))).toEqual([
      '##',
      '##',
      '##',
      '..',
    ]);
    expect(
      bitmapToRows(
        notdefBitmap({ ...createFont().metrics, cellHeight: 8, baseline: 2, capHeight: 4 }),
      ),
    ).toEqual(['....', '....', '####', '#..#', '#..#', '####', '....', '....']);
  });
});

describe('layoutText', () => {
  it('places glyphs by advance, with missing characters as .notdef', () => {
    const layout = layoutText(makeFont(), 'AB?');
    const [line] = layout.lines;
    expect(line!.map((g) => [g.x, g.advance, g.glyph !== null])).toEqual([
      [0, 4, true],
      [4, 2, true], // width 2 - 1 bearing + 1 spacing
      [6, 3, false], // notdef width 2 + spacing
    ]);
    expect(layout.minX).toBe(0);
    expect(layout.maxX).toBe(9);
  });

  it('splits lines and expands tabs', () => {
    const layout = layoutText(makeFont(), 'A\r\nB\tA');
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[1]!.map((g) => g.codepoint)).toEqual([0x42, 0x20, 0x20, 0x20, 0x20, 0x41]);
  });

  it('uses the cell width in monospace mode', () => {
    const font = setMetrics(makeFont(), { mode: 'monospace', monoAdvance: 5 });
    expect(layoutText(font, 'A?B').lines[0]!.map((g) => g.x)).toEqual([0, 5, 10]);
  });

  it('extends minX for negative bearings at the line start', () => {
    expect(layoutText(makeFont(), 'B').minX).toBe(-1);
  });

  it('finds the glyph under a pen position', () => {
    const layout = layoutText(makeFont(), 'AB\nB');
    expect(glyphAt(layout, 0, 0)?.codepoint).toBe(0x41);
    expect(glyphAt(layout, 4, 0)?.codepoint).toBe(0x42);
    expect(glyphAt(layout, 6, 0)).toBeNull();
    expect(glyphAt(layout, 0, 1)?.codepoint).toBe(0x42);
    expect(glyphAt(layout, 0, 2)).toBeNull();
  });
});

describe('renderLayout', () => {
  it('composites glyphs into one bitmap', () => {
    const { bitmap, originX } = renderLayout(layoutText(makeFont(), 'AB'), 0);
    expect(originX).toBe(0);
    expect(bitmapToRows(bitmap)).toEqual(['.#.##.', '#.###.', '#####.', '......']);
  });
});

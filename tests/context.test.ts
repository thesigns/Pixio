import { describe, expect, it } from 'vitest';
import { bitmapFromRows } from '../src/core/bitmap';
import { type Font, createFont, getGlyph, setGlyph } from '../src/core/font';
import { notdefAdvance } from '../src/core/notdef';
import { layoutContext, migrateContextText, normalizeContextText } from '../src/editor/context';

const A = 0x41;
const B = 0x42;
const C = 0x43;
const D = 0x44;

/** A proportional font where A–D have widths 1–4 (advance = width + letter spacing 1). */
function font(): Font {
  let f = createFont({
    metrics: {
      cellHeight: 4,
      baseline: 1,
      xHeight: 1,
      capHeight: 2,
      mode: 'proportional',
      letterSpacing: 1,
    },
    codepoints: [A, B, C, D],
  });
  [A, B, C, D].forEach((cp, i) => {
    f = setGlyph(f, {
      ...getGlyph(f, cp)!,
      bitmap: bitmapFromRows(Array(4).fill('#'.repeat(i + 1))),
    });
  });
  return f;
}

const wide = { minX: -1000, maxX: 1000 };
const xs = (items: { x: number }[]) => items.map((i) => i.x);

describe('layoutContext in codepoint order', () => {
  it('places neighbors by their advances on both sides', () => {
    const f = font();
    // Order: space, A, B, C, D. Around C (advance 4): B (3) and A (2) left, D right.
    const items = layoutContext(
      f,
      getGlyph(f, C)!,
      { source: 'codepoints', count: 2, text: '' },
      wide,
    );
    expect(xs(items)).toEqual([-3, -5, 4]);
  });

  it('does not wrap around', () => {
    const f = font();
    const items = layoutContext(
      f,
      getGlyph(f, D)!,
      { source: 'codepoints', count: 3, text: '' },
      wide,
    );
    expect(items.every((i) => i.x < 0)).toBe(true);
  });

  it('fills the visible range "to the edge"', () => {
    const f = font();
    const glyph = getGlyph(f, B)!;
    const all = layoutContext(f, glyph, { source: 'codepoints', count: 'edge', text: '' }, wide);
    expect(all).toHaveLength(4); // space and A left, C and D right
    const narrow = layoutContext(
      f,
      glyph,
      { source: 'codepoints', count: 'edge', text: '' },
      { minX: -1, maxX: 4 },
    );
    expect(xs(narrow)).toEqual([-2, 3]); // A reaches past the left edge, C past the right one
  });
});

describe('layoutContext with custom text', () => {
  it('splits the text at a space and repeats text without a space on both sides', () => {
    const f = font();
    const glyph = getGlyph(f, B)!; // advance 3
    const marked = layoutContext(f, glyph, { source: 'text', count: 1, text: 'AA D' }, wide);
    expect(xs(marked)).toEqual([-2, -4, 3]);
    const plain = layoutContext(f, glyph, { source: 'text', count: 1, text: 'A' }, wide);
    expect(xs(plain)).toEqual([-2, 3]);
  });

  it('draws further spaces as the edited glyph and missing characters as .notdef', () => {
    const f = font();
    const glyph = getGlyph(f, B)!;
    const items = layoutContext(f, glyph, { source: 'text', count: 1, text: ' ł ' }, wide);
    expect(items[1]!.bitmap).toBe(glyph.bitmap);
    expect(items[1]!.x).toBe(3 + notdefAdvance(f.metrics));
  });

  it('draws ? like any other character', () => {
    const f = font();
    const items = layoutContext(f, getGlyph(f, B)!, { source: 'text', count: 1, text: 'A?' }, wide);
    expect(items).toHaveLength(4); // A ? on both sides; ? is not in this font (.notdef)
  });
});

describe('migrateContextText', () => {
  it('turns the old ? mark into a space only in text without spaces', () => {
    expect(migrateContextText('HH?HH')).toBe('HH HH');
    expect(migrateContextText('n?n?n')).toBe('n n n');
    expect(migrateContextText('a? b')).toBe('a? b');
    expect(migrateContextText('nn oo')).toBe('nn oo');
  });
});

describe('normalizeContextText', () => {
  it('keeps one line of at most 100 characters', () => {
    expect(normalizeContextText('a\tb\r\nc d')).toBe('abc d');
    expect([...normalizeContextText('ł'.repeat(150))]).toHaveLength(100);
  });
});

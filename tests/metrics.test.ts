import { describe, expect, it } from 'vitest';
import { bitmapFromRows, createBitmap } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph, setMeta, setMetrics, type Glyph } from '../src/core/font';
import { advanceWidth, overflowsMonoCell, suggestMonoAdvance } from '../src/core/metrics';
import { isWhitespace, validateFont } from '../src/core/validate';

const glyph = (width: number, leftBearing = 0, advanceAdjust = 0): Glyph => ({
  codepoint: 0x41,
  leftBearing,
  advanceAdjust,
  bitmap: createBitmap(width, 12),
});

describe('advanceWidth', () => {
  const font = createFont({ codepoints: [] });

  it('proportional: bearing + width + spacing + adjust, never negative', () => {
    expect(advanceWidth(font.metrics, glyph(5))).toBe(6);
    expect(advanceWidth(font.metrics, glyph(3, -1))).toBe(3);
    expect(advanceWidth(font.metrics, glyph(5, 0, 2))).toBe(8);
    expect(advanceWidth(font.metrics, glyph(1, 0, -10))).toBe(0);
  });

  it('monospace: always monoAdvance', () => {
    const mono = setMetrics(font, { mode: 'monospace', monoAdvance: 7 }).metrics;
    expect(advanceWidth(mono, glyph(3, 0, 5))).toBe(7);
  });

  it('detects monospace overflow', () => {
    const mono = setMetrics(font, { mode: 'monospace', monoAdvance: 6 }).metrics;
    expect(overflowsMonoCell(mono, glyph(6))).toBe(false);
    expect(overflowsMonoCell(mono, glyph(7))).toBe(true);
    expect(overflowsMonoCell(mono, glyph(3, -1))).toBe(true);
    expect(overflowsMonoCell(mono, glyph(0, -5))).toBe(false);
  });
});

describe('suggestMonoAdvance', () => {
  it('picks the most common advance, ties to the wider', () => {
    let font = createFont({ codepoints: [0x41, 0x42, 0x43] });
    // Defaults: A, B, C are width 5 -> advance 6. Space (width 3) is not empty-width, counts as 4.
    expect(suggestMonoAdvance(font)).toBe(6);
    font = setGlyph(font, { ...getGlyph(font, 0x41)!, bitmap: createBitmap(7, 12) });
    font = setGlyph(font, { ...getGlyph(font, 0x42)!, bitmap: createBitmap(7, 12) });
    expect(suggestMonoAdvance(font)).toBe(8);
  });
});

describe('validateFont', () => {
  it('reports empty non-whitespace glyphs and no drawn glyphs', () => {
    const font = createFont({ codepoints: [0x41] });
    expect(validateFont(font)).toEqual([
      { level: 'warning', code: 'emptyGlyph', glyph: 0x41 },
      { level: 'warning', code: 'noDrawnGlyphs' },
    ]);
  });

  it('reports a missing family name as an error and mono overflow as a warning', () => {
    let font = createFont({ codepoints: [0x41] });
    font = setGlyph(font, {
      ...getGlyph(font, 0x41)!,
      bitmap: bitmapFromRows(Array(12).fill('#######')),
    });
    font = setMetrics(setMeta(font, { familyName: '  ' }), { mode: 'monospace', monoAdvance: 6 });
    expect(validateFont(font)).toEqual([
      { level: 'error', code: 'missingFamilyName' },
      { level: 'warning', code: 'monoOverflow', glyph: 0x41 },
    ]);
  });

  it('knows whitespace', () => {
    expect(isWhitespace(0x20)).toBe(true);
    expect(isWhitespace(0xa0)).toBe(true);
    expect(isWhitespace(0x2003)).toBe(true);
    expect(isWhitespace(0x41)).toBe(false);
  });
});

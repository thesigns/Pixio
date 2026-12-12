import { describe, expect, it } from 'vitest';
import { bitmapFromRows, bitmapToRows, createBitmap } from '../src/core/bitmap';
import {
  BASIC_LATIN,
  DEFAULT_METRICS,
  FontError,
  SPACE,
  addGlyphs,
  changeCellHeight,
  createFont,
  createGlyph,
  formatCodepoint,
  getGlyph,
  isValidCodepoint,
  removeGlyphs,
  setGlyph,
  setMeta,
  setMetrics,
  sortedCodepoints,
  updateGlyph,
} from '../src/core/font';

describe('createFont', () => {
  it('uses defaults and Basic Latin with an always-present space', () => {
    const font = createFont();
    expect(font.metrics).toEqual(DEFAULT_METRICS);
    expect(font.glyphs.size).toBe(BASIC_LATIN.length);
    expect(getGlyph(font, SPACE)?.bitmap.width).toBe(3);
    expect(getGlyph(font, 0x41)?.bitmap.width).toBe(5);
    expect(getGlyph(font, 0x41)?.bitmap.height).toBe(12);
  });

  it('always adds the space glyph', () => {
    const font = createFont({ codepoints: [0x41] });
    expect(sortedCodepoints(font)).toEqual([SPACE, 0x41]);
  });

  it('uses monoAdvance - 1 as the default width in monospace mode', () => {
    const font = createFont({ metrics: { mode: 'monospace', monoAdvance: 8 }, codepoints: [0x41] });
    expect(getGlyph(font, 0x41)?.bitmap.width).toBe(7);
  });

  it('rejects invalid metrics', () => {
    expect(() => createFont({ metrics: { cellHeight: 0 } })).toThrow(FontError);
    expect(() => createFont({ metrics: { cellHeight: 129 } })).toThrow(FontError);
    expect(() => createFont({ metrics: { baseline: 12 } })).toThrow(/baseline/);
    expect(() => createFont({ metrics: { capHeight: 10 } })).toThrow(/capHeight/);
  });
});

describe('codepoints', () => {
  it('validates', () => {
    expect(isValidCodepoint(0x20)).toBe(true);
    expect(isValidCodepoint(0x1f600)).toBe(true);
    expect(isValidCodepoint(0x1f)).toBe(false);
    expect(isValidCodepoint(0x85)).toBe(false);
    expect(isValidCodepoint(0xd800)).toBe(false);
    expect(isValidCodepoint(0x110000)).toBe(false);
    expect(isValidCodepoint(65.5)).toBe(false);
  });

  it('formats', () => {
    expect(formatCodepoint(0x41)).toBe('U+0041');
    expect(formatCodepoint(0x1f600)).toBe('U+1F600');
  });
});

describe('glyph operations', () => {
  const font = createFont({ codepoints: [0x41, 0x42] });

  it('setGlyph is immutable and shares unchanged glyphs', () => {
    const a = getGlyph(font, 0x41)!;
    const next = setGlyph(font, { ...a, bitmap: createBitmap(4, 12) });
    expect(getGlyph(font, 0x41)?.bitmap.width).toBe(5);
    expect(getGlyph(next, 0x41)?.bitmap.width).toBe(4);
    expect(getGlyph(next, 0x42)).toBe(getGlyph(font, 0x42));
    expect(setGlyph(next, getGlyph(next, 0x41)!)).toBe(next);
  });

  it('validates glyphs against metrics and limits', () => {
    const a = getGlyph(font, 0x41)!;
    expect(() => setGlyph(font, { ...a, bitmap: createBitmap(5, 11) })).toThrow(/cellHeight/);
    expect(() => setGlyph(font, { ...a, bitmap: createBitmap(256, 12) })).toThrow(/width/);
    expect(() => setGlyph(font, { ...a, leftBearing: -129 })).toThrow(/leftBearing/);
    expect(() => setGlyph(font, { ...a, leftBearing: 251, bitmap: createBitmap(5, 12) })).toThrow(
      /exceed/,
    );
    expect(() => setGlyph(font, { ...a, codepoint: 0x10 })).toThrow(/codepoint/);
  });

  it('updateGlyph requires an existing glyph', () => {
    expect(() => updateGlyph(font, 0x43, (g) => g)).toThrow(/U\+0043/);
  });

  it('adds only missing glyphs and removes any but space', () => {
    const added = addGlyphs(font, [0x41, 0x43, 0x43]);
    expect(sortedCodepoints(added)).toEqual([SPACE, 0x41, 0x42, 0x43]);
    expect(getGlyph(added, 0x41)).toBe(getGlyph(font, 0x41));
    expect(addGlyphs(font, [0x41])).toBe(font);
    expect(sortedCodepoints(removeGlyphs(added, [0x42, 0x99]))).toEqual([SPACE, 0x41, 0x43]);
    expect(() => removeGlyphs(added, [SPACE])).toThrow(/space/);
  });
});

describe('meta and metrics', () => {
  const font = createFont({ codepoints: [] });

  it('patches meta', () => {
    expect(setMeta(font, { familyName: 'Tiny' }).meta.familyName).toBe('Tiny');
  });

  it('patches metrics with validation, but not cellHeight', () => {
    expect(setMetrics(font, { letterSpacing: 2 }).metrics.letterSpacing).toBe(2);
    expect(() => setMetrics(font, { baseline: -1 })).toThrow();
    expect(() => setMetrics(font, { cellHeight: 10 } as never)).toThrow(/changeCellHeight/);
  });
});

describe('changeCellHeight', () => {
  const base = createFont({
    metrics: { cellHeight: 4, baseline: 1, xHeight: 2, capHeight: 3 },
    codepoints: [0x41],
  });
  const font = setGlyph(base, {
    ...getGlyph(base, 0x41)!,
    bitmap: bitmapFromRows(['#..', '.#.', '..#', '###']),
  });

  it('adds rows at the top without moving the baseline', () => {
    const taller = changeCellHeight(font, 6, 'top');
    expect(taller.metrics.baseline).toBe(1);
    expect(bitmapToRows(getGlyph(taller, 0x41)!.bitmap)).toEqual([
      '...',
      '...',
      '#..',
      '.#.',
      '..#',
      '###',
    ]);
    expect(getGlyph(taller, SPACE)!.bitmap.height).toBe(6);
  });

  it('adds rows at the bottom and moves the baseline with them', () => {
    const taller = changeCellHeight(font, 5, 'bottom');
    expect(taller.metrics.baseline).toBe(2);
    expect(bitmapToRows(getGlyph(taller, 0x41)!.bitmap)).toEqual([
      '#..',
      '.#.',
      '..#',
      '###',
      '...',
    ]);
  });

  it('removes rows and clamps baseline and guides', () => {
    const shorter = changeCellHeight(font, 2, 'top');
    expect(shorter.metrics).toMatchObject({ cellHeight: 2, baseline: 1, xHeight: 1, capHeight: 1 });
    expect(bitmapToRows(getGlyph(shorter, 0x41)!.bitmap)).toEqual(['..#', '###']);
    const cutBottom = changeCellHeight(font, 3, 'bottom');
    expect(cutBottom.metrics.baseline).toBe(0);
  });

  it('is a no-op for the same height and validates the range', () => {
    expect(changeCellHeight(font, 4, 'top')).toBe(font);
    expect(() => changeCellHeight(font, 0, 'top')).toThrow();
  });
});

describe('createGlyph', () => {
  it('creates an empty glyph of the default width', () => {
    const glyph = createGlyph(0x61, DEFAULT_METRICS);
    expect(glyph).toMatchObject({ codepoint: 0x61, leftBearing: 0, advanceAdjust: 0 });
    expect(glyph.bitmap.width).toBe(5);
  });
});

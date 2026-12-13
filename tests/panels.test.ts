import { describe, expect, it } from 'vitest';
import { bitmapFromRows } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph } from '../src/core/font';
import { suggestMetrics } from '../src/core/metrics';
import { heightChangeCrops } from '../src/ui/dialogs';
import { matchesGlyphQuery, parseGlyphQuery } from '../src/ui/glyphGrid';
import { pickTypedChar } from '../src/ui/glyphPanel';
import { previewLabel } from '../src/ui/charPreview';

describe('suggestMetrics', () => {
  it('matches the defaults at 12 px and stays valid at any height', () => {
    expect(suggestMetrics(12)).toEqual({ baseline: 3, xHeight: 5, capHeight: 7 });
    for (let h = 1; h <= 128; h++) {
      const m = suggestMetrics(h);
      expect(
        () => createFont({ metrics: { cellHeight: h, ...m }, codepoints: [] }),
        `height ${h}`,
      ).not.toThrow();
    }
  });
});

describe('glyph search', () => {
  const match = (q: string, cp: number) => matchesGlyphQuery(cp, parseGlyphQuery(q));

  it('matches everything for an empty query', () => {
    expect(match('  ', 0x41)).toBe(true);
  });

  it('matches typed characters, single letters case-insensitively', () => {
    expect(match('a', 0x41)).toBe(true);
    expect(match('a', 0x61)).toBe(true);
    expect(match('ąę', 0x105)).toBe(true);
    expect(match('ąę', 0x61)).toBe(false);
  });

  it('matches hex code prefixes with or without U+', () => {
    expect(match('U+01', 0x142)).toBe(true);
    expect(match('0142', 0x142)).toBe(true);
    expect(match('u+0041', 0x41)).toBe(true);
    expect(match('U+02', 0x142)).toBe(false);
  });
});

describe('pickTypedChar', () => {
  it('keeps the character before the caret', () => {
    expect(pickTypedChar('a', 1)).toBe('a');
    expect(pickTypedChar('ab', 2)).toBe('b');
    expect(pickTypedChar('ba', 1)).toBe('b');
    expect(pickTypedChar('xyz', 3)).toBe('z');
  });

  it('falls back to the first character with the caret at the start', () => {
    expect(pickTypedChar('ab', 0)).toBe('a');
  });

  it('handles characters outside the BMP', () => {
    expect(pickTypedChar('a😀', 3)).toBe('😀');
  });

  it('treats empty input and whitespace as clearing', () => {
    expect(pickTypedChar('', 0)).toBeNull();
    expect(pickTypedChar('a ', 2)).toBeNull();
  });
});

describe('previewLabel', () => {
  it('shows characters, combining marks on a dotted circle and placeholders', () => {
    expect(previewLabel(0x142)).toBe('ł');
    expect(previewLabel(0x301)).toBe('\u25cc\u0301');
    expect(previewLabel(0x20)).toBe('\u2423');
    expect(previewLabel(0xa0)).toBe('\u00b7');
  });
});

describe('heightChangeCrops', () => {
  const base = createFont({
    metrics: { cellHeight: 4, baseline: 1, xHeight: 2, capHeight: 3 },
    codepoints: [0x41],
  });
  const font = setGlyph(base, {
    ...getGlyph(base, 0x41)!,
    bitmap: bitmapFromRows(['.....', '..#..', '.....', '#....']),
  });

  it('detects pixels in removed rows', () => {
    expect(heightChangeCrops(font, 3, 'top')).toBe(false);
    expect(heightChangeCrops(font, 2, 'top')).toBe(true);
    expect(heightChangeCrops(font, 3, 'bottom')).toBe(true);
    expect(heightChangeCrops(font, 6, 'bottom')).toBe(false);
  });
});

describe('withNodes', () => {
  it('replaces placeholders with nodes and keeps the text', async () => {
    const { withNodes } = await import('../src/ui/dom');
    const node = { kind: 'kbd' } as unknown as Node;
    expect(withNodes('Press {key} now, {missing} stays', { key: node })).toEqual([
      'Press ',
      node,
      ' now, ',
      '{missing}',
      ' stays',
    ]);
  });
});

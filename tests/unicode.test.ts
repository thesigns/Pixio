import { describe, expect, it } from 'vitest';
import { createFont, isValidCodepoint } from '../src/core/font';
import {
  BLOCKS,
  UNICODE_VERSION,
  addableCodepoints,
  addableCount,
  blockOf,
  categoryOf,
  coverageByBlock,
  displayChar,
  filterBlocks,
  isAddable,
  parseCodepointQuery,
  planeOf,
} from '../src/core/unicode';

describe('Unicode blocks', () => {
  it('uses Unicode 17.0', () => {
    expect(UNICODE_VERSION).toBe('17.0.0');
  });

  it('are sorted, disjoint and within the codespace', () => {
    let previousEnd = -1;
    for (const block of BLOCKS) {
      expect(block.start, block.name).toBeGreaterThan(previousEnd);
      expect(block.end, block.name).toBeGreaterThanOrEqual(block.start);
      expect(block.plane, block.name).toBe(planeOf(block.start));
      expect(planeOf(block.end), block.name).toBe(block.plane);
      previousEnd = block.end;
    }
    expect(previousEnd).toBeLessThanOrEqual(0x10ffff);
  });

  it('finds the block of a codepoint', () => {
    expect(blockOf(0x41)?.name).toBe('Basic Latin');
    expect(blockOf(0x7f)?.name).toBe('Basic Latin');
    expect(blockOf(0x142)?.name).toBe('Latin Extended-A');
    expect(blockOf(0x2190)?.name).toBe('Arrows');
    expect(blockOf(0x1f600)?.name).toBe('Emoticons');
    expect(blockOf(0x10ffff)?.name).toBe('Supplementary Private Use Area-B');
    expect(blockOf(0x40000)).toBeUndefined();
  });

  it('filters blocks by name', () => {
    const names = filterBlocks(' LATIN ').map((b) => b.name);
    expect(names).toContain('Basic Latin');
    expect(names).toContain('Latin Extended-A');
    expect(names).not.toContain('Arrows');
    expect(filterBlocks('')).toHaveLength(BLOCKS.length);
  });
});

describe('Unicode categories', () => {
  it('returns the major category of assigned codepoints', () => {
    expect(categoryOf(0x41)).toBe('L');
    expect(categoryOf(0x301)).toBe('M');
    expect(categoryOf(0x35)).toBe('N');
    expect(categoryOf(0x21)).toBe('P');
    expect(categoryOf(0x2b)).toBe('S');
    expect(categoryOf(0x20)).toBe('Z');
    expect(categoryOf(0x00)).toBe('C');
    expect(categoryOf(0xe000)).toBe('C');
    expect(categoryOf(0xd800)).toBe('C');
  });

  it('includes characters new in Unicode 17.0', () => {
    expect(categoryOf(0x20c1)).toBe('S'); // SAUDI RIYAL SIGN
  });

  it('returns null for unassigned codepoints and noncharacters', () => {
    expect(categoryOf(0x378)).toBeNull();
    expect(categoryOf(0xfffe)).toBeNull();
    expect(categoryOf(0xfdd0)).toBeNull();
    expect(categoryOf(0x40000)).toBeNull();
  });

  it('marks only assigned, valid glyph codepoints as addable', () => {
    expect(isAddable(0x20)).toBe(true);
    expect(isAddable(0xe000)).toBe(true);
    expect(isAddable(0x1f)).toBe(false);
    expect(isAddable(0x85)).toBe(false);
    expect(isAddable(0xd800)).toBe(false);
    expect(isAddable(0x378)).toBe(false);
  });
});

describe('addableCodepoints', () => {
  it('matches a codepoint-by-codepoint check in every block', () => {
    for (const block of BLOCKS) {
      const expected: number[] = [];
      for (let cp = block.start; cp <= block.end; cp++) {
        if (isValidCodepoint(cp) && categoryOf(cp) !== null) expected.push(cp);
      }
      expect(addableCodepoints(block), block.name).toEqual(expected);
    }
  });

  it('counts the addable codepoints and the coverage of blocks', () => {
    const basicLatin = blockOf(0x41)!;
    const latin1 = blockOf(0xa0)!;
    expect(addableCount(basicLatin)).toBe(95);
    expect(addableCount(latin1)).toBe(96);
    // The unassigned U+0378 and the control U+0085 count towards no block.
    const font = createFont({
      codepoints: [0x41, 0x42, 0x378, 0x100, 0x85].filter(isValidCodepoint),
    });
    const coverage = coverageByBlock([...font.glyphs.keys(), 0x378, 0x85]);
    expect(coverage.get(basicLatin)).toBe(3); // space is always in the font
    expect(coverage.get(blockOf(0x100)!)).toBe(1);
    expect(coverage.has(latin1)).toBe(false);
    expect(coverage.has(blockOf(0x378)!)).toBe(false);
  });
});

describe('displayChar', () => {
  it('shows characters, marks on a dotted circle and placeholders for invisible ones', () => {
    expect(displayChar(0x41)).toBe('A');
    expect(displayChar(0x301)).toBe('\u25cc\u0301');
    expect(displayChar(0x20)).toBe('\u2423');
    expect(displayChar(0xa0)).toBe('\u00b7');
    expect(displayChar(0x1f)).toBe('\u00b7');
    expect(displayChar(0x200b)).toBe('\u00b7');
    expect(displayChar(0xe000)).toBe('\ue000');
    expect(displayChar(0x378)).toBe('');
  });
});

describe('parseCodepointQuery', () => {
  it('accepts a single character', () => {
    expect(parseCodepointQuery('ł')).toBe(0x142);
    expect(parseCodepointQuery(' A ')).toBe(0x41);
    expect(parseCodepointQuery('😀')).toBe(0x1f600);
  });

  it('accepts codes with or without U+', () => {
    expect(parseCodepointQuery('U+142')).toBe(0x142);
    expect(parseCodepointQuery('u+1F600')).toBe(0x1f600);
    expect(parseCodepointQuery('0142')).toBe(0x142);
    expect(parseCodepointQuery('1f600')).toBe(0x1f600);
  });

  it('leaves names and invalid codes alone', () => {
    expect(parseCodepointQuery('')).toBeNull();
    expect(parseCodepointQuery('latin')).toBeNull();
    expect(parseCodepointQuery('face')).toBeNull();
    expect(parseCodepointQuery('142')).toBeNull();
    expect(parseCodepointQuery('U+110000')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { characterName, searchNames } from '../src/core/unicodeNameSearch';

describe('characterName', () => {
  it('returns stored names', () => {
    expect(characterName(0x41)).toBe('LATIN CAPITAL LETTER A');
    expect(characterName(0x142)).toBe('LATIN SMALL LETTER L WITH STROKE');
    expect(characterName(0x2190)).toBe('LEFTWARDS ARROW');
    expect(characterName(0x1f600)).toBe('GRINNING FACE');
    expect(characterName(0x20c1)).toBe('SAUDI RIYAL SIGN'); // new in Unicode 17.0
  });

  it('gives controls their control alias', () => {
    expect(characterName(0x00)).toBe('NULL');
    expect(characterName(0x0a)).toBe('LINE FEED');
    expect(characterName(0x85)).toBe('NEXT LINE');
  });

  it('derives names that follow from the codepoint', () => {
    expect(characterName(0x4e00)).toBe('CJK UNIFIED IDEOGRAPH-4E00');
    expect(characterName(0x20000)).toBe('CJK UNIFIED IDEOGRAPH-20000');
    expect(characterName(0xf900)).toBe('CJK COMPATIBILITY IDEOGRAPH-F900');
    expect(characterName(0x17000)).toBe('TANGUT IDEOGRAPH-17000');
    expect(characterName(0x13460)).toBe('EGYPTIAN HIEROGLYPH-13460');
    expect(characterName(0x1b170)).toBe('NUSHU CHARACTER-1B170');
  });

  it('derives Hangul syllable names', () => {
    expect(characterName(0xac00)).toBe('HANGUL SYLLABLE GA');
    expect(characterName(0xac01)).toBe('HANGUL SYLLABLE GAG');
    expect(characterName(0xd4db)).toBe('HANGUL SYLLABLE PWILH');
    expect(characterName(0xd7a3)).toBe('HANGUL SYLLABLE HIH');
  });

  it('returns null for unnamed codepoints', () => {
    expect(characterName(0x378)).toBeNull();
    expect(characterName(0xe000)).toBeNull();
    expect(characterName(0xd800)).toBeNull();
    expect(characterName(0x40000)).toBeNull();
  });
});

describe('searchNames', () => {
  it('matches word starts in any order, case-insensitively', () => {
    const { codepoints } = searchNames('l stroke', 100);
    expect(codepoints).toContain(0x141);
    expect(codepoints).toContain(0x142);
    expect(codepoints).not.toContain(0x41);
    expect(searchNames('Arrow LEFT', 500).codepoints).toContain(0x2190);
    expect(searchNames('ogonek', 100).codepoints).toEqual(
      expect.arrayContaining([0x104, 0x105, 0x118, 0x119]),
    );
  });

  it('matches single letters as whole words only', () => {
    const { codepoints } = searchNames('l stroke', 100);
    expect(codepoints).not.toContain(0xd8); // LATIN CAPITAL LETTER O WITH STROKE
    expect(codepoints).not.toContain(0x110); // LATIN CAPITAL LETTER D WITH STROKE
    expect(searchNames('a ogonek', 10).codepoints).toEqual([0x104, 0x105]);
  });

  it('matches words after hyphens but not inside words', () => {
    expect(searchNames('pointing', 2000).codepoints).toContain(0x25c0); // BLACK LEFT-POINTING TRIANGLE
    expect(searchNames('troke', 100).total).toBe(0);
  });

  it('returns codepoints in order and caps them at the limit', () => {
    const all = searchNames('latin', 100_000);
    const capped = searchNames('latin', 10);
    expect(capped.codepoints).toEqual(all.codepoints.slice(0, 10));
    expect(capped.total).toBe(all.total);
    expect(all.codepoints).toEqual([...all.codepoints].sort((a, b) => a - b));
  });

  it('does not search derived names', () => {
    expect(searchNames('ideograph', 10).codepoints).not.toContain(0x4e00);
    expect(searchNames('hangul syllable', 10).total).toBe(0);
  });

  it('finds nothing for an empty query', () => {
    expect(searchNames('   ', 10)).toEqual({ codepoints: [], total: 0 });
  });
});

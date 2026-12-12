import { describe, expect, it } from 'vitest';
import { CHARSETS, parseCodepoints } from '../src/core/charsets';

describe('charsets', () => {
  it('have the expected sizes', () => {
    expect(CHARSETS['basic-latin']).toHaveLength(95);
    expect(CHARSETS['latin-1']).toHaveLength(96);
    expect(CHARSETS.polish).toHaveLength(18);
    expect(CHARSETS['latin-ext-a']).toHaveLength(128);
  });
});

describe('parseCodepoints', () => {
  const ok = (input: string) => {
    const result = parseCodepoints(input);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.codepoints;
  };

  it('parses literal characters, including astral ones', () => {
    expect(ok('ł')).toEqual([0x142]);
    expect(ok('ąę 😀')).toEqual([0x105, 0x119, 0x1f600]);
    expect(ok(',')).toEqual([0x2c]);
  });

  it('parses U+ codes and ranges, case-insensitive', () => {
    expect(ok('U+0142')).toEqual([0x142]);
    expect(ok('u+41')).toEqual([0x41]);
    expect(ok('U+2190-U+2193')).toEqual([0x2190, 0x2191, 0x2192, 0x2193]);
    expect(ok('U+2190-2191, U+41')).toEqual([0x2190, 0x2191, 0x41]);
  });

  it('deduplicates and keeps first-seen order', () => {
    expect(ok('b a b U+61')).toEqual([0x62, 0x61]);
  });

  it('treats a lone U as a letter', () => {
    expect(ok('U')).toEqual([0x55]);
  });

  it('reports errors', () => {
    expect(parseCodepoints('U+0010')).toEqual({
      ok: false,
      error: { code: 'invalidCodepoint', token: 'U+0010' },
    });
    expect(parseCodepoints('U+50-U+40')).toEqual({
      ok: false,
      error: { code: 'invalidRange', token: 'U+50-U+40' },
    });
    expect(parseCodepoints('U+0-U+FFFF')).toMatchObject({
      ok: false,
      error: { code: 'rangeTooLarge' },
    });
    expect(parseCodepoints('U+D800')).toMatchObject({
      ok: false,
      error: { code: 'invalidCodepoint' },
    });
  });

  it('returns nothing for blank input', () => {
    expect(ok('   ')).toEqual([]);
  });
});

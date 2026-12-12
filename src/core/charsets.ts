import { BASIC_LATIN, isValidCodepoint } from './font';

export type CharsetId = 'basic-latin' | 'latin-1' | 'polish' | 'latin-ext-a';

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function chars(text: string): number[] {
  return [...text].map((ch) => ch.codePointAt(0)!);
}

export const CHARSETS: Readonly<Record<CharsetId, readonly number[]>> = {
  'basic-latin': BASIC_LATIN,
  'latin-1': range(0xa0, 0xff),
  polish: chars('ĄĆĘŁŃÓŚŹŻąćęłńóśźż'),
  'latin-ext-a': range(0x100, 0x17f),
};

/** Largest range accepted in one input, to avoid accidentally adding huge blocks. */
export const MAX_RANGE = 4096;

export type ParseError =
  | { code: 'invalidCodepoint'; token: string }
  | { code: 'invalidRange'; token: string }
  | { code: 'rangeTooLarge'; token: string };

export type ParseResult = { ok: true; codepoints: number[] } | { ok: false; error: ParseError };

const CODE_TOKEN = /^U\+([0-9A-F]{1,6})(?:-(?:U\+)?([0-9A-F]{1,6}))?,?$/i;

/**
 * Parses user input for adding glyphs. Tokens are separated by whitespace:
 * - `U+0142` adds one codepoint, `U+2190-U+2193` (or `U+2190-2193`) adds a range;
 * - anything else adds each of its characters literally, e.g. `ąę` or `,`.
 * Duplicates are removed; order of first appearance is kept.
 */
export function parseCodepoints(input: string): ParseResult {
  const result: number[] = [];
  const seen = new Set<number>();
  const add = (cp: number): void => {
    if (!seen.has(cp)) {
      seen.add(cp);
      result.push(cp);
    }
  };

  for (const token of input.split(/\s+/).filter(Boolean)) {
    const match = CODE_TOKEN.exec(token);
    if (match) {
      const from = parseInt(match[1]!, 16);
      const to = match[2] === undefined ? from : parseInt(match[2], 16);
      if (to < from) return { ok: false, error: { code: 'invalidRange', token } };
      if (to - from + 1 > MAX_RANGE) return { ok: false, error: { code: 'rangeTooLarge', token } };
      for (let cp = from; cp <= to; cp++) {
        if (!isValidCodepoint(cp)) return { ok: false, error: { code: 'invalidCodepoint', token } };
        add(cp);
      }
      continue;
    }
    for (const cp of chars(token)) {
      if (!isValidCodepoint(cp)) return { ok: false, error: { code: 'invalidCodepoint', token } };
      add(cp);
    }
  }
  return { ok: true, codepoints: result };
}

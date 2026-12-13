import { DERIVED_NAME_RANGES, NAME_DATA } from './unicodeNames';

// Must match HANGUL in scripts/unicode-data.mjs, which checks it against UnicodeData.txt.
const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;

// Short names of the jamo that make up Hangul syllable names (Unicode §3.12).
const JAMO_L = 'G GG N D DD R M B BB S SS - J JJ C K T P H'
  .split(' ')
  .map((j) => (j === '-' ? '' : j));
const JAMO_V = 'A AE YA YAE EO E YEO YE O WA WAE OE YO U WEO WE WI YU EU YI I'.split(' ');
const JAMO_T = [
  '',
  ...'G GG GS N NJ NH D L LG LM LB LS LT LP LH M B BS S SS NG J C K T P H'.split(' '),
];

// Explicit names decoded into parallel arrays, in codepoint order.
const codepoints: number[] = [];
const names: string[] = [];
{
  let previous = -1;
  for (const token of NAME_DATA.split('|')) {
    const match = /^([0-9a-z]+)([A-Z].*)$/.exec(token);
    if (!match) continue;
    previous += parseInt(match[1]!, 36) + 1;
    codepoints.push(previous);
    names.push(match[2]!);
  }
}

function indexOfCodepoint(cp: number): number {
  let lo = 0;
  let hi = codepoints.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const value = codepoints[mid]!;
    if (value === cp) return mid;
    if (value < cp) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function hangulName(cp: number): string {
  const index = cp - HANGUL_FIRST;
  const l = Math.floor(index / (21 * 28));
  const v = Math.floor((index % (21 * 28)) / 28);
  const t = index % 28;
  return `HANGUL SYLLABLE ${JAMO_L[l]}${JAMO_V[v]}${JAMO_T[t]}`;
}

/** The character's name, or null for unnamed codepoints (unassigned, private use, surrogates). */
export function characterName(cp: number): string | null {
  const i = indexOfCodepoint(cp);
  if (i >= 0) return names[i]!;
  if (cp >= HANGUL_FIRST && cp <= HANGUL_LAST) return hangulName(cp);
  for (const [first, last, prefix] of DERIVED_NAME_RANGES) {
    if (cp >= first && cp <= last) return prefix + cp.toString(16).toUpperCase().padStart(4, '0');
  }
  return null;
}

const isBoundary = (ch: string | undefined): boolean =>
  ch === undefined || ch === ' ' || ch === '-';

/**
 * Whether `word` starts a word of `name` (words are separated by spaces and hyphens). A single
 * letter or digit must be a whole word: as a prefix it would match LATIN, LETTER… everywhere.
 */
function startsWord(name: string, word: string): boolean {
  for (let i = name.indexOf(word); i !== -1; i = name.indexOf(word, i + 1)) {
    if (!isBoundary(name[i - 1])) continue;
    if (word.length > 1 || isBoundary(name[i + 1])) return true;
  }
  return false;
}

export interface NameSearchResult {
  /** Matching codepoints in codepoint order, at most `limit` of them. */
  codepoints: number[];
  /** All matches, including those beyond the limit. */
  total: number;
}

/**
 * Finds characters whose name contains every word of the query as the start of a word, in any
 * order, case-insensitively. Derived names (ideographs, Hangul syllables…) are not searched.
 */
export function searchNames(query: string, limit: number): NameSearchResult {
  const words = query.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const result: NameSearchResult = { codepoints: [], total: 0 };
  if (words.length === 0) return result;
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (!words.every((word) => startsWord(name, word))) continue;
    result.total++;
    if (result.codepoints.length < limit) result.codepoints.push(codepoints[i]!);
  }
  return result;
}

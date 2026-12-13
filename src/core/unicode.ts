import { isValidCodepoint } from './font';
import { BLOCK_DATA, CATEGORY_DATA, UNICODE_VERSION } from './unicodeData';

export { UNICODE_VERSION };

/** Major general category: Letter, Mark, Number, Punctuation, Symbol, Separator, Other. */
export type MajorCategory = 'L' | 'M' | 'N' | 'P' | 'S' | 'Z' | 'C';

export interface UnicodeBlock {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly plane: number;
}

export const BLOCKS: readonly UnicodeBlock[] = BLOCK_DATA.map(([start, end, name]) => ({
  name,
  start,
  end,
  plane: planeOf(start),
}));

export function planeOf(cp: number): number {
  return cp >> 16;
}

// Decoded once into parallel arrays for binary search.
const rangeStarts: number[] = [];
const rangeEnds: number[] = [];
const rangeCategories: MajorCategory[] = [];
{
  let previousEnd = -1;
  for (const match of CATEGORY_DATA.matchAll(/([LMNPSZC])([0-9a-z]+)\.([0-9a-z]+)/g)) {
    const start = previousEnd + 1 + parseInt(match[2]!, 36);
    const end = start + parseInt(match[3]!, 36);
    rangeStarts.push(start);
    rangeEnds.push(end);
    rangeCategories.push(match[1] as MajorCategory);
    previousEnd = end;
  }
}

/** Index of the last item in `starts` that is <= cp, or -1. */
function lastStartAtOrBefore(starts: readonly number[], cp: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid]! <= cp) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

const blockStarts = BLOCKS.map((block) => block.start);

export function blockOf(cp: number): UnicodeBlock | undefined {
  const block = BLOCKS[lastStartAtOrBefore(blockStarts, cp)];
  return block && cp <= block.end ? block : undefined;
}

/** The major general category of an assigned codepoint, or null when it is unassigned. */
export function categoryOf(cp: number): MajorCategory | null {
  const i = lastStartAtOrBefore(rangeStarts, cp);
  return i >= 0 && cp <= rangeEnds[i]! ? rangeCategories[i]! : null;
}

export function isAssigned(cp: number): boolean {
  return categoryOf(cp) !== null;
}

/** Whether the codepoint can be added to a font: assigned and a valid glyph codepoint. */
export function isAddable(cp: number): boolean {
  return isValidCodepoint(cp) && isAssigned(cp);
}

/** The addable codepoints of a block, in order. */
export function addableCodepoints(block: UnicodeBlock): number[] {
  const result: number[] = [];
  // Walk the assigned ranges that overlap the block rather than every codepoint.
  let i = Math.max(0, lastStartAtOrBefore(rangeStarts, block.start));
  for (; i < rangeStarts.length && rangeStarts[i]! <= block.end; i++) {
    const from = Math.max(rangeStarts[i]!, block.start);
    const to = Math.min(rangeEnds[i]!, block.end);
    for (let cp = from; cp <= to; cp++) if (isValidCodepoint(cp)) result.push(cp);
  }
  return result;
}

const addableCounts = new Map<UnicodeBlock, number>();

/** The number of addable codepoints in a block (cached: it does not depend on the font). */
export function addableCount(block: UnicodeBlock): number {
  let count = addableCounts.get(block);
  if (count === undefined) {
    count = addableCodepoints(block).length;
    addableCounts.set(block, count);
  }
  return count;
}

/** How many addable codepoints of each block the given codepoints cover. */
export function coverageByBlock(codepoints: Iterable<number>): Map<UnicodeBlock, number> {
  const coverage = new Map<UnicodeBlock, number>();
  for (const cp of codepoints) {
    if (!isAddable(cp)) continue;
    const block = blockOf(cp);
    if (block) coverage.set(block, (coverage.get(block) ?? 0) + 1);
  }
  return coverage;
}

export function isPrivateUse(cp: number): boolean {
  return (
    (cp >= 0xe000 && cp <= 0xf8ff) ||
    (cp >= 0xf0000 && cp <= 0xffffd) ||
    (cp >= 0x100000 && cp <= 0x10fffd)
  );
}

/**
 * What a character map cell shows: the character itself; combining marks on a dotted circle;
 * `␣` for space and `·` for other separators and invisible characters (controls, format
 * characters, surrogates); nothing for unassigned codepoints.
 */
export function displayChar(cp: number): string {
  const category = categoryOf(cp);
  if (category === null) return '';
  if (cp === 0x20) return '␣';
  if (category === 'M') return `◌${String.fromCodePoint(cp)}`;
  if (category === 'Z' || (category === 'C' && !isPrivateUse(cp))) return '·';
  return String.fromCodePoint(cp);
}

/** Blocks whose name contains the query, case-insensitively. */
export function filterBlocks(query: string): UnicodeBlock[] {
  const q = query.trim().toLowerCase();
  return q ? BLOCKS.filter((block) => block.name.toLowerCase().includes(q)) : [...BLOCKS];
}

/**
 * The codepoint a filter query points at, if it is one: a single character, `U+` with 1–6 hex
 * digits, or 4–6 bare hex digits with at least one digit (so words such as "face" stay names).
 */
export function parseCodepointQuery(query: string): number | null {
  const q = query.trim();
  const chars = [...q];
  if (chars.length === 1) return chars[0]!.codePointAt(0)!;
  const match = /^u\+([0-9a-f]{1,6})$/i.exec(q) ?? /^(?=.*\d)([0-9a-f]{4,6})$/i.exec(q);
  if (!match) return null;
  const cp = parseInt(match[1]!, 16);
  return cp <= 0x10ffff ? cp : null;
}

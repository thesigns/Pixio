import { isEmpty } from './bitmap';
import { type Font, sortedGlyphs } from './font';
import { overflowsMonoCell } from './metrics';

export type IssueCode = 'missingFamilyName' | 'noDrawnGlyphs' | 'emptyGlyph' | 'monoOverflow';

export interface Issue {
  level: 'error' | 'warning';
  code: IssueCode;
  /** Codepoint of the affected glyph, for glyph-level issues. */
  glyph?: number;
}

/** English descriptions for the API and CLI (the UI uses i18n). */
export const ISSUE_MESSAGES: Record<IssueCode, string> = {
  missingFamilyName: 'The font has no family name.',
  noDrawnGlyphs: 'No glyph has any pixels.',
  emptyGlyph: 'The glyph has no pixels.',
  monoOverflow: 'The glyph extends outside the monospace cell.',
};

const WHITESPACE = /^\p{White_Space}$/u;

export function isWhitespace(codepoint: number): boolean {
  return WHITESPACE.test(String.fromCodePoint(codepoint));
}

/** Problems worth reporting before export. Errors block export, warnings do not. */
export function validateFont(font: Font): Issue[] {
  const issues: Issue[] = [];
  if (font.meta.familyName.trim() === '')
    issues.push({ level: 'error', code: 'missingFamilyName' });

  let drawn = 0;
  for (const glyph of sortedGlyphs(font)) {
    const empty = isEmpty(glyph.bitmap);
    if (!empty) drawn++;
    if (empty && !isWhitespace(glyph.codepoint)) {
      issues.push({ level: 'warning', code: 'emptyGlyph', glyph: glyph.codepoint });
    }
    if (font.metrics.mode === 'monospace' && overflowsMonoCell(font.metrics, glyph)) {
      issues.push({ level: 'warning', code: 'monoOverflow', glyph: glyph.codepoint });
    }
  }
  if (drawn === 0) issues.push({ level: 'warning', code: 'noDrawnGlyphs' });
  return issues;
}

import type { Bitmap } from '../core/bitmap';
import { type Font, type Glyph, sortedCodepoints } from '../core/font';
import { advanceWidth } from '../core/metrics';
import { notdefAdvance, notdefBitmap } from '../core/notdef';

export type ContextSource = 'codepoints' | 'text';
/** Context glyphs per side in codepoint order; 'edge' fills the visible canvas. */
export type ContextCount = 1 | 2 | 3 | 'edge';

export const CONTEXT_COUNTS: readonly ContextCount[] = [1, 2, 3, 'edge'];
export const CONTEXT_TEXT_MAX = 100;
/**
 * Stands for the edited glyph in the context text. A space, since a space glyph has nothing to
 * look at, and this leaves every visible character (including `?`) free for the context.
 */
export const CONTEXT_MARK = ' ';
/** A safety cap for 'edge' at tiny zoom levels. */
const MAX_PER_SIDE = 256;

export interface ContextOptions {
  source: ContextSource;
  count: ContextCount;
  text: string;
}

/** A context glyph to draw: its bitmap at pen position `x` (pixels from the edited glyph's origin). */
export interface ContextItem {
  bitmap: Bitmap;
  leftBearing: number;
  x: number;
}

/**
 * Context text as used: one line of at most CONTEXT_TEXT_MAX characters. Tabs and line breaks
 * are dropped rather than turned into spaces, which would mark the edited glyph.
 */
export function normalizeContextText(text: string): string {
  return [...text.replace(/[\t\r\n]/g, '')].slice(0, CONTEXT_TEXT_MAX).join('');
}

/**
 * Context text saved before the space became the mark used `?`. Text with `?` and no space
 * is converted, so it keeps its meaning.
 */
export function migrateContextText(text: string): string {
  return text.includes('?') && !text.includes(' ') ? text.replaceAll('?', ' ') : text;
}

/**
 * The context glyphs around `glyph` (SPEC §5.2). `visible` is the visible pen range in pixels
 * relative to the glyph origin, used by the 'edge' count.
 */
export function layoutContext(
  font: Font,
  glyph: Glyph,
  options: ContextOptions,
  visible: { minX: number; maxX: number },
): ContextItem[] {
  const { metrics } = font;
  const items: ContextItem[] = [];
  const advance = (g: Glyph): number => advanceWidth(metrics, g);
  const ownAdvance = advance(glyph);

  if (options.source === 'codepoints') {
    const codepoints = sortedCodepoints(font);
    const index = codepoints.indexOf(glyph.codepoint);
    if (index < 0) return items;
    const limit = options.count === 'edge' ? MAX_PER_SIDE : options.count;
    const edge = options.count === 'edge';

    let x = 0;
    for (let i = index - 1, n = 0; i >= 0 && n < limit; i--, n++) {
      if (edge && x <= visible.minX) break;
      const g = font.glyphs.get(codepoints[i]!)!;
      x -= advance(g);
      items.push({ bitmap: g.bitmap, leftBearing: g.leftBearing, x });
    }
    x = ownAdvance;
    for (let i = index + 1, n = 0; i < codepoints.length && n < limit; i++, n++) {
      if (edge && x >= visible.maxX) break;
      const g = font.glyphs.get(codepoints[i]!)!;
      items.push({ bitmap: g.bitmap, leftBearing: g.leftBearing, x });
      x += advance(g);
    }
    return items;
  }

  const text = normalizeContextText(options.text);
  const mark = text.indexOf(CONTEXT_MARK);
  const left = mark < 0 ? text : text.slice(0, mark);
  const right = mark < 0 ? text : text.slice(mark + CONTEXT_MARK.length);
  const notdef = notdefBitmap(metrics);
  const notdefStep = notdefAdvance(metrics);
  const place = (ch: string): { bitmap: Bitmap; leftBearing: number; advance: number } => {
    const g = ch === CONTEXT_MARK ? glyph : font.glyphs.get(ch.codePointAt(0)!);
    return g
      ? { bitmap: g.bitmap, leftBearing: g.leftBearing, advance: advance(g) }
      : { bitmap: notdef, leftBearing: 0, advance: notdefStep };
  };

  let x = 0;
  for (const ch of [...left].reverse()) {
    const p = place(ch);
    x -= p.advance;
    items.push({ bitmap: p.bitmap, leftBearing: p.leftBearing, x });
  }
  x = ownAdvance;
  for (const ch of right) {
    const p = place(ch);
    items.push({ bitmap: p.bitmap, leftBearing: p.leftBearing, x });
    x += p.advance;
  }
  return items;
}

import { type Bitmap, createBitmap, resizeBitmap } from './bitmap';

/**
 * Font document model. All values are immutable; every operation returns a new
 * Font that shares unchanged parts with the previous one (cheap undo snapshots).
 */

export interface FontMeta {
  readonly familyName: string;
  readonly styleName: string;
  readonly version: string;
  readonly designer: string;
  readonly copyright: string;
  readonly license: string;
  readonly licenseUrl: string;
}

export type FontMode = 'proportional' | 'monospace';

export interface FontMetrics {
  /** Glyph bitmap height in pixels. */
  readonly cellHeight: number;
  /** Pixel rows below the baseline (= descent). */
  readonly baseline: number;
  /** Pixels above the baseline. */
  readonly xHeight: number;
  /** Pixels above the baseline. */
  readonly capHeight: number;
  readonly mode: FontMode;
  /** Proportional mode: pixels added after each glyph. */
  readonly letterSpacing: number;
  /** Monospace mode: fixed advance width in pixels. */
  readonly monoAdvance: number;
}

export interface Glyph {
  readonly codepoint: number;
  /** Horizontal offset of the bitmap from the glyph origin, in pixels; may be negative. */
  readonly leftBearing: number;
  /** Proportional mode: extra pixels added to the advance; may be negative. */
  readonly advanceAdjust: number;
  /** `width` columns × `cellHeight` rows. */
  readonly bitmap: Bitmap;
}

export interface Font {
  readonly meta: FontMeta;
  readonly metrics: FontMetrics;
  /** Keyed by codepoint. Use `sortedGlyphs` for codepoint order. */
  readonly glyphs: ReadonlyMap<number, Glyph>;
}

export const LIMITS = {
  cellHeightMin: 1,
  cellHeightMax: 128,
  glyphWidthMax: 255,
  leftBearingMin: -128,
  /** Maximum of leftBearing + width (keeps font-unit coordinates within int16). */
  extentMax: 255,
  advanceAdjustMin: -255,
  advanceAdjustMax: 255,
  letterSpacingMin: -32,
  letterSpacingMax: 64,
  monoAdvanceMin: 1,
  monoAdvanceMax: 255,
} as const;

export const SPACE = 0x20;
export const DEFAULT_GLYPH_WIDTH = 5;
export const DEFAULT_SPACE_WIDTH = 3;

export const DEFAULT_META: FontMeta = {
  familyName: 'Untitled',
  styleName: 'Regular',
  version: '1.000',
  designer: '',
  copyright: '',
  license: 'SIL Open Font License 1.1',
  licenseUrl: 'https://openfontlicense.org',
};

export const DEFAULT_METRICS: FontMetrics = {
  cellHeight: 12,
  baseline: 3,
  xHeight: 5,
  capHeight: 7,
  mode: 'proportional',
  letterSpacing: 1,
  monoAdvance: 6,
};

/** Basic Latin, U+0020–U+007E. */
export const BASIC_LATIN: readonly number[] = Array.from(
  { length: 0x7f - 0x20 },
  (_, i) => 0x20 + i,
);

export class FontError extends Error {
  override name = 'FontError';
}

function assertInt(name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new FontError(`${name} must be an integer in ${min}..${max}, got ${value}`);
  }
}

/**
 * Codepoints a glyph may be assigned to: Unicode scalar values from U+0020 up,
 * excluding surrogates and C1 controls (U+007F–U+009F).
 */
export function isValidCodepoint(cp: number): boolean {
  return (
    Number.isInteger(cp) &&
    cp >= 0x20 &&
    cp <= 0x10ffff &&
    !(cp >= 0x7f && cp <= 0x9f) &&
    !(cp >= 0xd800 && cp <= 0xdfff)
  );
}

export function assertCodepoint(cp: number): void {
  if (!isValidCodepoint(cp)) throw new FontError(`Invalid codepoint ${formatCodepoint(cp)}`);
}

export function formatCodepoint(cp: number): string {
  if (!Number.isInteger(cp) || cp < 0) return String(cp);
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function ascent(metrics: FontMetrics): number {
  return metrics.cellHeight - metrics.baseline;
}

export function validateMetrics(metrics: FontMetrics): void {
  assertInt('cellHeight', metrics.cellHeight, LIMITS.cellHeightMin, LIMITS.cellHeightMax);
  assertInt('baseline', metrics.baseline, 0, metrics.cellHeight - 1);
  const up = ascent(metrics);
  assertInt('xHeight', metrics.xHeight, 0, up);
  assertInt('capHeight', metrics.capHeight, 0, up);
  if (metrics.mode !== 'proportional' && metrics.mode !== 'monospace') {
    throw new FontError(`mode must be "proportional" or "monospace", got ${String(metrics.mode)}`);
  }
  assertInt(
    'letterSpacing',
    metrics.letterSpacing,
    LIMITS.letterSpacingMin,
    LIMITS.letterSpacingMax,
  );
  assertInt('monoAdvance', metrics.monoAdvance, LIMITS.monoAdvanceMin, LIMITS.monoAdvanceMax);
}

export function validateMeta(meta: FontMeta): void {
  for (const key of Object.keys(DEFAULT_META) as (keyof FontMeta)[]) {
    if (typeof meta[key] !== 'string') throw new FontError(`meta.${key} must be a string`);
  }
}

export function validateGlyph(glyph: Glyph, metrics: FontMetrics): void {
  assertCodepoint(glyph.codepoint);
  const where = formatCodepoint(glyph.codepoint);
  const { width, height } = glyph.bitmap;
  if (height !== metrics.cellHeight) {
    throw new FontError(
      `${where}: bitmap height ${height} must equal cellHeight ${metrics.cellHeight}`,
    );
  }
  assertInt(`${where} width`, width, 0, LIMITS.glyphWidthMax);
  assertInt(`${where} leftBearing`, glyph.leftBearing, LIMITS.leftBearingMin, LIMITS.extentMax);
  if (glyph.leftBearing + width > LIMITS.extentMax) {
    throw new FontError(`${where}: leftBearing + width must not exceed ${LIMITS.extentMax}`);
  }
  assertInt(
    `${where} advanceAdjust`,
    glyph.advanceAdjust,
    LIMITS.advanceAdjustMin,
    LIMITS.advanceAdjustMax,
  );
}

/** Default bitmap width for a new glyph in the given metrics. */
export function defaultGlyphWidth(metrics: FontMetrics, codepoint: number): number {
  if (codepoint === SPACE) return DEFAULT_SPACE_WIDTH;
  if (metrics.mode === 'monospace') return Math.max(1, metrics.monoAdvance - 1);
  return DEFAULT_GLYPH_WIDTH;
}

export function createGlyph(codepoint: number, metrics: FontMetrics, width?: number): Glyph {
  const glyph: Glyph = {
    codepoint,
    leftBearing: 0,
    advanceAdjust: 0,
    bitmap: createBitmap(width ?? defaultGlyphWidth(metrics, codepoint), metrics.cellHeight),
  };
  validateGlyph(glyph, metrics);
  return glyph;
}

export interface CreateFontOptions {
  meta?: Partial<FontMeta>;
  metrics?: Partial<FontMetrics>;
  /** Codepoints to create empty glyphs for. Defaults to Basic Latin. Space is always added. */
  codepoints?: Iterable<number>;
}

export function createFont(options: CreateFontOptions = {}): Font {
  const meta: FontMeta = { ...DEFAULT_META, ...options.meta };
  const metrics: FontMetrics = { ...DEFAULT_METRICS, ...options.metrics };
  validateMeta(meta);
  validateMetrics(metrics);
  const font: Font = { meta, metrics, glyphs: new Map() };
  return addGlyphs(font, [SPACE, ...(options.codepoints ?? BASIC_LATIN)]);
}

export function getGlyph(font: Font, codepoint: number): Glyph | undefined {
  return font.glyphs.get(codepoint);
}

export function sortedGlyphs(font: Font): Glyph[] {
  return [...font.glyphs.values()].sort((a, b) => a.codepoint - b.codepoint);
}

export function sortedCodepoints(font: Font): number[] {
  return [...font.glyphs.keys()].sort((a, b) => a - b);
}

/** Inserts or replaces a glyph. */
export function setGlyph(font: Font, glyph: Glyph): Font {
  if (font.glyphs.get(glyph.codepoint) === glyph) return font;
  validateGlyph(glyph, font.metrics);
  const glyphs = new Map(font.glyphs);
  glyphs.set(glyph.codepoint, glyph);
  return { ...font, glyphs };
}

/** Replaces several glyphs at once (one new Map). */
export function setGlyphs(font: Font, list: Iterable<Glyph>): Font {
  let glyphs: Map<number, Glyph> | null = null;
  for (const glyph of list) {
    if ((glyphs ?? font.glyphs).get(glyph.codepoint) === glyph) continue;
    validateGlyph(glyph, font.metrics);
    glyphs ??= new Map(font.glyphs);
    glyphs.set(glyph.codepoint, glyph);
  }
  return glyphs ? { ...font, glyphs } : font;
}

export function updateGlyph(font: Font, codepoint: number, fn: (glyph: Glyph) => Glyph): Font {
  const glyph = font.glyphs.get(codepoint);
  if (!glyph) throw new FontError(`No glyph for ${formatCodepoint(codepoint)}`);
  return setGlyph(font, fn(glyph));
}

/** Adds empty glyphs for codepoints not yet in the font. */
export function addGlyphs(font: Font, codepoints: Iterable<number>): Font {
  const list: Glyph[] = [];
  const seen = new Set<number>();
  for (const cp of codepoints) {
    assertCodepoint(cp);
    if (font.glyphs.has(cp) || seen.has(cp)) continue;
    seen.add(cp);
    list.push(createGlyph(cp, font.metrics));
  }
  return setGlyphs(font, list);
}

export function removeGlyphs(font: Font, codepoints: Iterable<number>): Font {
  let glyphs: Map<number, Glyph> | null = null;
  for (const cp of codepoints) {
    if (cp === SPACE) throw new FontError('The space glyph (U+0020) cannot be removed');
    if (!(glyphs ?? font.glyphs).has(cp)) continue;
    glyphs ??= new Map(font.glyphs);
    glyphs.delete(cp);
  }
  return glyphs ? { ...font, glyphs } : font;
}

export function setMeta(font: Font, patch: Partial<FontMeta>): Font {
  const meta: FontMeta = { ...font.meta, ...patch };
  validateMeta(meta);
  return { ...font, meta };
}

/** Updates metrics other than `cellHeight` (use `changeCellHeight` for that). */
export function setMetrics(font: Font, patch: Partial<Omit<FontMetrics, 'cellHeight'>>): Font {
  if ('cellHeight' in patch) {
    throw new FontError('Use changeCellHeight() to change cellHeight');
  }
  const metrics: FontMetrics = { ...font.metrics, ...patch };
  validateMetrics(metrics);
  return { ...font, metrics };
}

/**
 * Changes the cell height by adding or removing rows at the top (above the ascent)
 * or at the bottom (below the descent). With 'bottom', the baseline moves with the
 * rows so glyph shapes keep their position relative to it. Guides are clamped.
 */
export function changeCellHeight(font: Font, cellHeight: number, anchor: 'top' | 'bottom'): Font {
  assertInt('cellHeight', cellHeight, LIMITS.cellHeightMin, LIMITS.cellHeightMax);
  const delta = cellHeight - font.metrics.cellHeight;
  if (delta === 0) return font;
  const edges = anchor === 'top' ? { top: delta } : { bottom: delta };
  const baseline = Math.min(
    cellHeight - 1,
    Math.max(0, font.metrics.baseline + (anchor === 'bottom' ? delta : 0)),
  );
  const up = cellHeight - baseline;
  const metrics: FontMetrics = {
    ...font.metrics,
    cellHeight,
    baseline,
    xHeight: Math.min(font.metrics.xHeight, up),
    capHeight: Math.min(font.metrics.capHeight, up),
  };
  validateMetrics(metrics);
  const glyphs = new Map<number, Glyph>();
  for (const [cp, glyph] of font.glyphs) {
    glyphs.set(cp, { ...glyph, bitmap: resizeBitmap(glyph.bitmap, edges) });
  }
  return { ...font, metrics, glyphs };
}

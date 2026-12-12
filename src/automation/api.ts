import { bitmapFromRows, createBitmap, isEmpty, type Bitmap } from '../core/bitmap';
import { CHARSETS, type CharsetId, MAX_RANGE, parseCodepoints } from '../core/charsets';
import {
  type Font,
  type FontMeta,
  type FontMetrics,
  type Glyph,
  DEFAULT_META,
  DEFAULT_METRICS,
  addGlyphs,
  changeCellHeight,
  createFont,
  formatCodepoint,
  isValidCodepoint,
  removeGlyphs,
  setGlyphs,
  setMeta,
  setMetrics,
  sortedGlyphs,
  validateGlyph,
} from '../core/font';
import { advanceWidth, suggestMetrics } from '../core/metrics';
import type { DocumentStore } from '../core/store';
import { ISSUE_MESSAGES, type Issue, type IssueCode, validateFont } from '../core/validate';
import type { Editor } from '../editor/editor';
import { convertTtf } from '../export';
import { buildTtf } from '../export/ttf';
import {
  type GlyphJson,
  type PixioFileJson,
  fontFromJson,
  fontToJson,
  glyphToJson,
} from '../storage/projectFile';

export const API_VERSION = '1.3.0';

/** A glyph reference: a single character (`'a'`), a code (`'U+0061'`) or a codepoint number. */
export type GlyphRef = string | number;

export interface GlyphInput {
  /** `cellHeight` row strings of equal length (`'.'` off, `'#'` on); `[]` for a zero-width glyph. */
  pixels: readonly string[];
  leftBearing?: number;
  advanceAdjust?: number;
}

export interface GlyphInfo extends GlyphJson {
  char: string;
  /** Advance width in pixels, from the glyph and the font's mode and spacing. */
  advance: number;
}

export interface GlyphListItem {
  char: string;
  codepoint: number;
  width: number;
  state: 'empty' | 'drawn';
}

export interface ApiIssue {
  level: 'error' | 'warning';
  code: IssueCode;
  message: string;
  glyph?: string;
}

export interface NewFontOptions extends Partial<FontMetrics & FontMeta> {
  /** Character sets to include; default `['basic-latin']`. */
  charsets?: CharsetId[];
}

export interface RenderTextOptions {
  /** Screen pixels per font pixel, 1–16; default 4. */
  scale?: number;
  /** Shade each character's advance box. */
  showAdvances?: boolean;
}

export interface RenderSheetOptions {
  scale?: number;
  /** Glyphs per row; default 16. */
  columns?: number;
}

/** Turns layouts and glyphs into PNG data URLs; provided by the browser layer. */
export interface Rasterizer {
  text(font: Font, text: string, options: Required<RenderTextOptions>): Promise<string>;
  sheet(font: Font, options: Required<RenderSheetOptions>): Promise<string>;
}

export interface ApiHost {
  store: DocumentStore;
  editor: Editor;
  /** Whether this tab may edit (it holds the editing lock). */
  isActive(): boolean;
  /** Replaces the project like File → New (clears history and the file name). */
  newProject(font: Font): void;
  rasterizer?: Rasterizer;
  /** Loads font bytes in the browser and reports whether it accepted them. */
  testFont?: (bytes: Uint8Array, text: string) => Promise<{ ok: boolean; error?: string }>;
  /** The preview panel's sample text. */
  preview?: { getText(): string; setText(text: string): void };
}

export class PixioApiError extends Error {
  override name = 'PixioApiError';
}

const fail = (message: string): never => {
  throw new PixioApiError(message);
};

const charOf = (codepoint: number): string => String.fromCodePoint(codepoint);

/** Resolves a glyph reference to a codepoint, or throws. */
export function resolveRef(ref: GlyphRef): number {
  let codepoint: number | undefined;
  if (typeof ref === 'number') codepoint = ref;
  else if (typeof ref === 'string') {
    const chars = [...ref];
    if (chars.length === 1) codepoint = chars[0]!.codePointAt(0);
    else if (/^U\+[0-9A-F]{1,6}$/i.test(ref)) codepoint = Number.parseInt(ref.slice(2), 16);
  }
  if (codepoint === undefined || !isValidCodepoint(codepoint)) {
    fail(
      `Invalid glyph reference ${JSON.stringify(ref)}: use one character, "U+XXXX" or a codepoint number`,
    );
  }
  return codepoint!;
}

function toBitmap(input: GlyphInput, cellHeight: number, where: string): Bitmap {
  if (!input || !Array.isArray(input.pixels))
    fail(`${where}: "pixels" must be an array of row strings`);
  const rows = input.pixels;
  if (rows.length === 0) return createBitmap(0, cellHeight);
  if (rows.length !== cellHeight)
    fail(`${where}: expected ${cellHeight} rows (cellHeight), got ${rows.length}`);
  const width = rows[0]!.length;
  rows.forEach((row, y) => {
    if (typeof row !== 'string') fail(`${where}: row ${y} is not a string`);
    if (row.length !== width)
      fail(`${where}: row ${y} has length ${row.length}, row 0 has ${width}`);
    if (/[^.#]/.test(row)) fail(`${where}: row ${y} may only contain "." and "#"`);
  });
  return bitmapFromRows(rows);
}

function optionalInt(value: unknown, name: string, where: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value))
    fail(`${where}: "${name}" must be an integer`);
  return value as number;
}

function checkKeys(patch: object, known: object, what: string): void {
  if (!patch || typeof patch !== 'object') fail(`Expected an object of ${what}s`);
  for (const key of Object.keys(patch)) if (!(key in known)) fail(`Unknown ${what} "${key}"`);
}

/**
 * The automation API exposed as `window.pixio`. Every change goes through the
 * document store, so it is undoable, autosaved and shown in the editor at once.
 */
export function createPixioApi(host: ApiHost) {
  const { store, editor } = host;

  /** Applies one undoable change; errors leave the document untouched. */
  const mutate = (label: string, fn: (font: Font) => Font, glyph?: number): void => {
    if (!host.isActive()) fail('This tab is not active: Pixio is being edited in another tab.');
    if (store.inTransaction) fail('A drawing gesture is in progress; try again when it ends.');
    try {
      store.apply(label, fn, glyph);
    } catch (error) {
      if (error instanceof PixioApiError) throw error;
      fail(error instanceof Error ? error.message : String(error));
    }
  };

  const buildGlyph = (font: Font, ref: GlyphRef, input: GlyphInput): Glyph => {
    const codepoint = resolveRef(ref);
    const where = `Glyph ${formatCodepoint(codepoint)}`;
    const existing = font.glyphs.get(codepoint);
    const glyph: Glyph = {
      codepoint,
      bitmap: toBitmap(input, font.metrics.cellHeight, where),
      leftBearing:
        optionalInt(input.leftBearing, 'leftBearing', where) ?? existing?.leftBearing ?? 0,
      advanceAdjust:
        optionalInt(input.advanceAdjust, 'advanceAdjust', where) ?? existing?.advanceAdjust ?? 0,
    };
    try {
      validateGlyph(glyph, font.metrics);
    } catch (error) {
      fail(`${where}: ${error instanceof Error ? error.message : String(error)}`);
    }
    return glyph;
  };

  const glyphInfo = (font: Font, glyph: Glyph): GlyphInfo => ({
    char: charOf(glyph.codepoint),
    ...glyphToJson(glyph),
    advance: advanceWidth(font.metrics, glyph),
  });

  const clampScale = (scale: number | undefined, fallback: number): number =>
    Math.min(16, Math.max(1, Math.round(scale ?? fallback)));

  const rasterizer = (): Rasterizer =>
    host.rasterizer ?? fail('Rendering is not available in this environment.');

  return {
    apiVersion: API_VERSION,

    /** A short overview of the API, for discovery from the console. */
    help(): string {
      return HELP_TEXT;
    },

    // --- Project ---

    getFont(): PixioFileJson {
      return fontToJson(store.font);
    },

    loadFont(json: PixioFileJson): void {
      let font: Font;
      try {
        font = fontFromJson(json);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      mutate('api.loadFont', () => font);
    },

    newFont(options: NewFontOptions = {}): void {
      if (!host.isActive()) fail('This tab is not active: Pixio is being edited in another tab.');
      const { charsets = ['basic-latin'], ...rest } = options;
      for (const id of charsets) if (!(id in CHARSETS)) fail(`Unknown character set "${id}"`);
      const cellHeight = rest.cellHeight ?? DEFAULT_METRICS.cellHeight;
      const suggested = rest.cellHeight === undefined ? {} : suggestMetrics(cellHeight);
      const metrics: Partial<FontMetrics> = { ...suggested };
      const meta: Partial<FontMeta> = {};
      for (const [key, value] of Object.entries(rest)) {
        if (value === undefined) continue;
        if (key in DEFAULT_METRICS) (metrics as Record<string, unknown>)[key] = value;
        else if (key in DEFAULT_META) (meta as Record<string, unknown>)[key] = value;
        else fail(`Unknown option "${key}"`);
      }
      let font: Font;
      try {
        font = createFont({ metrics, meta, codepoints: charsets.flatMap((id) => CHARSETS[id]) });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      host.newProject(font);
    },

    /**
     * Changes metrics in one undo step. A new `cellHeight` adds or removes rows at
     * the top (default) or bottom of every glyph; the baseline stays put from the bottom.
     */
    setMetrics(patch: Partial<FontMetrics>, options: { anchor?: 'top' | 'bottom' } = {}): void {
      checkKeys(patch, DEFAULT_METRICS, 'metric');
      const { cellHeight, ...rest } = patch;
      mutate('api.setMetrics', (font) => {
        let next = font;
        if (cellHeight !== undefined && cellHeight !== font.metrics.cellHeight) {
          next = changeCellHeight(next, cellHeight, options.anchor ?? 'top');
        }
        return Object.keys(rest).length > 0 ? setMetrics(next, rest) : next;
      });
    },

    setMeta(patch: Partial<FontMeta>): void {
      checkKeys(patch, DEFAULT_META, 'metadata field');
      mutate('api.setMeta', (font) => setMeta(font, patch));
    },

    // --- Glyphs ---

    listGlyphs(): GlyphListItem[] {
      return sortedGlyphs(store.font).map((g) => ({
        char: charOf(g.codepoint),
        codepoint: g.codepoint,
        width: g.bitmap.width,
        state: isEmpty(g.bitmap) ? 'empty' : 'drawn',
      }));
    },

    getGlyph(ref: GlyphRef): GlyphInfo | null {
      const font = store.font;
      const glyph = font.glyphs.get(resolveRef(ref));
      return glyph ? glyphInfo(font, glyph) : null;
    },

    /** Sets a glyph's pixels and spacing, creating it if missing. */
    setGlyph(ref: GlyphRef, input: GlyphInput): void {
      const glyph = buildGlyph(store.font, ref, input);
      mutate('api.setGlyph', (font) => setGlyphs(font, [glyph]), glyph.codepoint);
    },

    /** Sets several glyphs in one undo step; keys are glyph references. All or nothing. */
    setGlyphs(glyphs: Record<string, GlyphInput>): void {
      if (!glyphs || typeof glyphs !== 'object')
        fail('setGlyphs expects an object of glyph inputs');
      const font = store.font;
      const list = Object.entries(glyphs).map(([ref, input]) => buildGlyph(font, ref, input));
      if (list.length === 0) return;
      mutate('api.setGlyphs', (f) => setGlyphs(f, list), list[0]!.codepoint);
    },

    removeGlyph(ref: GlyphRef): void {
      const codepoint = resolveRef(ref);
      if (!store.font.glyphs.has(codepoint))
        fail(`Glyph ${formatCodepoint(codepoint)} is not in the font`);
      mutate('api.removeGlyph', (font) => removeGlyphs(font, [codepoint]), codepoint);
    },

    /** Adds empty glyphs from text such as `"ł → U+2190-U+2193"`. Returns the added codepoints. */
    addGlyphs(input: string): number[] {
      const parsed = parseCodepoints(String(input));
      if (!parsed.ok) {
        const { code, token } = parsed.error;
        fail(
          code === 'rangeTooLarge'
            ? `Range "${token}" is larger than ${MAX_RANGE} codepoints`
            : `Cannot parse "${token}" (${code})`,
        );
      }
      const codepoints = parsed.ok
        ? parsed.codepoints.filter((cp) => !store.font.glyphs.has(cp))
        : [];
      if (codepoints.length > 0) mutate('api.addGlyphs', (font) => addGlyphs(font, codepoints));
      return codepoints;
    },

    /** Adds the missing glyphs of a preset. Returns the added codepoints. */
    addCharset(preset: CharsetId): number[] {
      if (!(preset in CHARSETS)) fail(`Unknown character set "${preset}"`);
      const codepoints = CHARSETS[preset].filter((cp) => !store.font.glyphs.has(cp));
      if (codepoints.length > 0) mutate('api.addCharset', (font) => addGlyphs(font, codepoints));
      return codepoints;
    },

    // --- Editor ---

    selectGlyph(ref: GlyphRef): void {
      const codepoint = resolveRef(ref);
      if (!store.font.glyphs.has(codepoint))
        fail(`Glyph ${formatCodepoint(codepoint)} is not in the font`);
      editor.selectGlyph(codepoint);
    },

    // The preview text is a view setting, not part of the document, so these
    // work in an inactive tab too.
    getPreviewText(): string {
      return (host.preview ?? fail('The preview is not available in this environment.')).getText();
    },

    setPreviewText(text: string): void {
      const preview = host.preview ?? fail('The preview is not available in this environment.');
      if (typeof text !== 'string') fail('setPreviewText expects a string');
      preview.setText(text);
    },

    undo(): boolean {
      if (!host.isActive()) fail('This tab is not active: Pixio is being edited in another tab.');
      return store.undo() !== undefined;
    },

    redo(): boolean {
      if (!host.isActive()) fail('This tab is not active: Pixio is being edited in another tab.');
      return store.redo() !== undefined;
    },

    // --- Feedback ---

    /** Renders text with the current font (black on white) as a PNG data URL. */
    async renderText(text: string, options: RenderTextOptions = {}): Promise<string> {
      return rasterizer().text(store.font, String(text), {
        scale: clampScale(options.scale, 4),
        showAdvances: options.showAdvances ?? false,
      });
    },

    /** Renders every glyph in a labelled grid as a PNG data URL. */
    async renderGlyphSheet(options: RenderSheetOptions = {}): Promise<string> {
      return rasterizer().sheet(store.font, {
        scale: clampScale(options.scale, 4),
        columns: Math.min(64, Math.max(1, Math.round(options.columns ?? 16))),
      });
    },

    validate(): ApiIssue[] {
      return validateFont(store.font).map((issue: Issue) => ({
        level: issue.level,
        code: issue.code,
        message: ISSUE_MESSAGES[issue.code],
        ...(issue.glyph !== undefined && { glyph: charOf(issue.glyph) }),
      }));
    },

    // --- Export ---

    /** Builds the font file. Fails if validation reports errors. */
    async exportFont(format: 'ttf' | 'woff' | 'woff2' = 'ttf'): Promise<Uint8Array> {
      const errors = validateFont(store.font).filter((i) => i.level === 'error');
      if (errors.length > 0) {
        fail(`Cannot export: ${errors.map((e) => ISSUE_MESSAGES[e.code]).join(' ')}`);
      }
      if (format !== 'ttf' && format !== 'woff' && format !== 'woff2') {
        fail(`Unknown format "${String(format)}": use 'ttf', 'woff' or 'woff2'`);
      }
      return convertTtf(buildTtf(store.font), format);
    },

    /** Builds the TTF and loads it in the browser, which validates it (OTS in Chrome). */
    async testFont(text = 'Hamburgefonstiv'): Promise<{ ok: boolean; error?: string }> {
      const tester = host.testFont ?? fail('Font loading is not available in this environment.');
      return tester(buildTtf(store.font), String(text));
    },
  };
}

export type PixioApi = ReturnType<typeof createPixioApi>;

const HELP_TEXT = `Pixio automation API ${API_VERSION}. Full reference: docs/automation.md

Glyph refs: 'a' | 'U+0061' | 0x61. Pixels: row strings, '.' off, '#' on, cellHeight rows.

Project   getFont() loadFont(json) newFont(opts) setMetrics(patch, {anchor}) setMeta(patch)
Glyphs    listGlyphs() getGlyph(ref) setGlyph(ref, {pixels, leftBearing?, advanceAdjust?})
          setGlyphs({ref: input, ...}) removeGlyph(ref) addGlyphs('ł U+2190-U+2193') addCharset(id)
Editor    selectGlyph(ref) undo() redo() setPreviewText(text) getPreviewText()
Feedback  renderText(text, {scale, showAdvances}) renderGlyphSheet({scale, columns}) validate()
Export    exportFont('ttf' | 'woff' | 'woff2') → Uint8Array, testFont(text) → {ok, error?}

Every change is one undo step, autosaved and shown in the editor.`;

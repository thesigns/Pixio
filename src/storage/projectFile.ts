import { type Bitmap, bitmapFromRows, bitmapToRows, createBitmap } from '../core/bitmap';
import {
  DEFAULT_META,
  type Font,
  FontError,
  type FontMeta,
  type FontMetrics,
  type Glyph,
  SPACE,
  createGlyph,
  formatCodepoint,
  sortedGlyphs,
  validateGlyph,
  validateMeta,
  validateMetrics,
} from '../core/font';

/**
 * The `.pixio` project file: UTF-8 JSON. Glyph pixels are stored as row strings
 * ('.' off, '#' on), so files stay human-readable and diff-friendly.
 * This module is DOM-free (shared by the browser app, tests and the CLI).
 */

export const FILE_FORMAT = 'pixio';
export const SCHEMA_VERSION = 1;
export const FILE_EXTENSION = '.pixio';
export const MIME_TYPE = 'application/json';

export interface GlyphJson {
  codepoint: number;
  width: number;
  leftBearing: number;
  advanceAdjust: number;
  pixels: string[];
}

export interface PixioFileJson {
  format: typeof FILE_FORMAT;
  schemaVersion: number;
  meta: FontMeta;
  metrics: FontMetrics;
  glyphs: GlyphJson[];
}

export type ProjectFileErrorCode =
  'invalidJson' | 'notPixio' | 'unsupportedVersion' | 'invalidData';

export class ProjectFileError extends Error {
  override name = 'ProjectFileError';
  constructor(
    readonly code: ProjectFileErrorCode,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
  }
}

export function glyphToJson(glyph: Glyph): GlyphJson {
  return {
    codepoint: glyph.codepoint,
    width: glyph.bitmap.width,
    leftBearing: glyph.leftBearing,
    advanceAdjust: glyph.advanceAdjust,
    // A zero-width glyph would be a column of empty strings; store [] instead.
    pixels: glyph.bitmap.width === 0 ? [] : bitmapToRows(glyph.bitmap),
  };
}

export function fontToJson(font: Font): PixioFileJson {
  return {
    format: FILE_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    meta: { ...font.meta },
    metrics: { ...font.metrics },
    glyphs: sortedGlyphs(font).map(glyphToJson),
  };
}

export function serializeProject(font: Font): string {
  return `${JSON.stringify(fontToJson(font), null, 2)}\n`;
}

// --- Parsing -----------------------------------------------------------------

type JsonObject = Record<string, unknown>;

function invalid(detail: string): never {
  throw new ProjectFileError('invalidData', detail);
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function expectObject(value: unknown, path: string): JsonObject {
  if (!isObject(value)) invalid(`${path} must be an object`);
  return value;
}

function expectInt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) invalid(`${path} must be an integer`);
  return value;
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== 'string') invalid(`${path} must be a string`);
  return value;
}

/** Runs model validation and re-throws its errors as file errors. */
function check(fn: () => void, path: string): void {
  try {
    fn();
  } catch (error) {
    if (error instanceof FontError || error instanceof RangeError)
      invalid(`${path}: ${error.message}`);
    throw error;
  }
}

function parseMeta(value: unknown): FontMeta {
  const obj = expectObject(value, 'meta');
  const meta = { ...DEFAULT_META };
  for (const key of Object.keys(DEFAULT_META) as (keyof FontMeta)[]) {
    // Missing metadata fields fall back to defaults; present ones must be strings.
    if (obj[key] !== undefined) meta[key] = expectString(obj[key], `meta.${key}`);
  }
  check(() => validateMeta(meta), 'meta');
  return meta;
}

function parseMetrics(value: unknown): FontMetrics {
  const obj = expectObject(value, 'metrics');
  const mode = obj.mode;
  if (mode !== 'proportional' && mode !== 'monospace') {
    invalid('metrics.mode must be "proportional" or "monospace"');
  }
  const metrics: FontMetrics = {
    cellHeight: expectInt(obj.cellHeight, 'metrics.cellHeight'),
    baseline: expectInt(obj.baseline, 'metrics.baseline'),
    xHeight: expectInt(obj.xHeight, 'metrics.xHeight'),
    capHeight: expectInt(obj.capHeight, 'metrics.capHeight'),
    mode,
    letterSpacing: expectInt(obj.letterSpacing, 'metrics.letterSpacing'),
    monoAdvance: expectInt(obj.monoAdvance, 'metrics.monoAdvance'),
  };
  check(() => validateMetrics(metrics), 'metrics');
  return metrics;
}

function parseGlyph(value: unknown, index: number, metrics: FontMetrics): Glyph {
  const path = `glyphs[${index}]`;
  const obj = expectObject(value, path);
  const codepoint = expectInt(obj.codepoint, `${path}.codepoint`);
  const where = `${path} (${formatCodepoint(codepoint)})`;
  const width = expectInt(obj.width, `${where}.width`);
  if (!Array.isArray(obj.pixels)) invalid(`${where}.pixels must be an array of strings`);
  const rows = obj.pixels.map((row, y) => expectString(row, `${where}.pixels[${y}]`));

  let bitmap: Bitmap;
  if (width === 0 && rows.length === 0) {
    bitmap = createBitmap(0, metrics.cellHeight);
  } else {
    if (rows.length !== metrics.cellHeight) {
      invalid(`${where}.pixels has ${rows.length} rows, expected cellHeight ${metrics.cellHeight}`);
    }
    rows.forEach((row, y) => {
      if (row.length !== width) {
        invalid(`${where}.pixels[${y}] has length ${row.length}, expected width ${width}`);
      }
    });
    try {
      bitmap = bitmapFromRows(rows);
    } catch (error) {
      invalid(`${where}.pixels: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const glyph: Glyph = {
    codepoint,
    leftBearing:
      obj.leftBearing === undefined ? 0 : expectInt(obj.leftBearing, `${where}.leftBearing`),
    advanceAdjust:
      obj.advanceAdjust === undefined ? 0 : expectInt(obj.advanceAdjust, `${where}.advanceAdjust`),
    bitmap,
  };
  check(() => validateGlyph(glyph, metrics), where);
  return glyph;
}

/** Upgrades older schema versions to the current one. Only version 1 exists so far. */
function migrate(obj: JsonObject, version: number): JsonObject {
  if (version === SCHEMA_VERSION) return obj;
  throw new ProjectFileError(
    'unsupportedVersion',
    `schemaVersion ${version} is not supported (this Pixio reads up to ${SCHEMA_VERSION})`,
  );
}

/** Parses an already-decoded JSON value (e.g. from the automation API). */
export function fontFromJson(value: unknown): Font {
  if (!isObject(value) || value.format !== FILE_FORMAT) {
    throw new ProjectFileError('notPixio', 'missing "format": "pixio"');
  }
  const version = value.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ProjectFileError('unsupportedVersion', 'schemaVersion must be a positive integer');
  }
  const obj = migrate(value, version);

  const meta = parseMeta(obj.meta);
  const metrics = parseMetrics(obj.metrics);
  if (!Array.isArray(obj.glyphs)) invalid('glyphs must be an array');

  const glyphs = new Map<number, Glyph>();
  obj.glyphs.forEach((item, index) => {
    const glyph = parseGlyph(item, index, metrics);
    if (glyphs.has(glyph.codepoint)) {
      invalid(`glyphs[${index}]: duplicate codepoint ${formatCodepoint(glyph.codepoint)}`);
    }
    glyphs.set(glyph.codepoint, glyph);
  });
  // The space glyph is always present.
  if (!glyphs.has(SPACE)) glyphs.set(SPACE, createGlyph(SPACE, metrics));

  return { meta, metrics, glyphs };
}

export function parseProject(text: string): Font {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ProjectFileError(
      'invalidJson',
      error instanceof Error ? error.message : String(error),
    );
  }
  return fontFromJson(value);
}

/** File name for saving, derived from the family name. */
export function projectFileName(font: Font): string {
  const base = font.meta.familyName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, ' ');
  return `${base || 'Untitled'}${FILE_EXTENSION}`;
}

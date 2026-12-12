import { describe, expect, it } from 'vitest';
import { bitmapFromRows, bitmapToRows, createBitmap } from '../src/core/bitmap';
import { SPACE, createFont, getGlyph, setGlyph, sortedCodepoints } from '../src/core/font';
import {
  ProjectFileError,
  fontToJson,
  parseProject,
  projectFileName,
  serializeProject,
} from '../src/storage/projectFile';

function sampleFont() {
  const base = createFont({
    meta: { familyName: 'Tiny Sans', designer: 'Test' },
    metrics: { cellHeight: 4, baseline: 1, xHeight: 2, capHeight: 3 },
    codepoints: [0x41, 0x142],
  });
  return setGlyph(base, {
    ...getGlyph(base, 0x41)!,
    leftBearing: -1,
    advanceAdjust: 2,
    bitmap: bitmapFromRows(['.#.', '#.#', '###', '...']),
  });
}

function errorOf(fn: () => unknown): ProjectFileError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ProjectFileError) return error;
    throw error;
  }
  throw new Error('expected a ProjectFileError');
}

describe('serialize / parse', () => {
  it('round-trips a font exactly', () => {
    const font = sampleFont();
    const parsed = parseProject(serializeProject(font));
    expect(parsed.meta).toEqual(font.meta);
    expect(parsed.metrics).toEqual(font.metrics);
    expect(sortedCodepoints(parsed)).toEqual(sortedCodepoints(font));
    const a = getGlyph(parsed, 0x41)!;
    expect(a).toMatchObject({ leftBearing: -1, advanceAdjust: 2 });
    expect(bitmapToRows(a.bitmap)).toEqual(['.#.', '#.#', '###', '...']);
  });

  it('writes readable JSON with glyphs sorted by codepoint and one row per line', () => {
    const text = serializeProject(sampleFont());
    expect(text).toContain('"format": "pixio"');
    expect(text).toContain('      "pixels": [\n        ".#.",\n');
    expect(fontToJson(sampleFont()).glyphs.map((g) => g.codepoint)).toEqual([SPACE, 0x41, 0x142]);
  });

  it('stores zero-width glyphs with empty pixels and reads them back', () => {
    const base = sampleFont();
    const font = setGlyph(base, { ...getGlyph(base, SPACE)!, bitmap: createBitmap(0, 4) });
    const json = fontToJson(font);
    expect(json.glyphs[0]).toMatchObject({ codepoint: SPACE, width: 0, pixels: [] });
    expect(getGlyph(parseProject(serializeProject(font)), SPACE)!.bitmap.width).toBe(0);
  });
});

describe('parse errors', () => {
  const valid = () => fontToJson(sampleFont()) as unknown as Record<string, any>;

  it('rejects broken JSON and foreign files', () => {
    expect(errorOf(() => parseProject('{')).code).toBe('invalidJson');
    expect(errorOf(() => parseProject('{"hello":1}')).code).toBe('notPixio');
    expect(errorOf(() => parseProject('[]')).code).toBe('notPixio');
  });

  it('rejects unknown schema versions', () => {
    const doc = valid();
    doc.schemaVersion = 99;
    expect(errorOf(() => parseProject(JSON.stringify(doc))).code).toBe('unsupportedVersion');
    doc.schemaVersion = '1';
    expect(errorOf(() => parseProject(JSON.stringify(doc))).code).toBe('unsupportedVersion');
  });

  it.each([
    ['bad metrics type', (d: any) => (d.metrics.cellHeight = '4'), /metrics\.cellHeight/],
    ['metrics out of range', (d: any) => (d.metrics.baseline = 9), /baseline/],
    ['bad mode', (d: any) => (d.metrics.mode = 'wide'), /mode/],
    ['wrong row count', (d: any) => d.glyphs[1].pixels.pop(), /rows/],
    ['wrong row length', (d: any) => (d.glyphs[1].pixels[0] = '.#'), /length/],
    ['bad pixel char', (d: any) => (d.glyphs[1].pixels[0] = '.x.'), /Invalid pixel/],
    ['duplicate codepoint', (d: any) => (d.glyphs[2].codepoint = 0x41), /duplicate/],
    ['invalid codepoint', (d: any) => (d.glyphs[1].codepoint = 5), /codepoint/],
    ['meta not a string', (d: any) => (d.meta.designer = 3), /meta\.designer/],
    ['glyphs not an array', (d: any) => (d.glyphs = {}), /glyphs/],
  ])('rejects %s', (_name, mutate, message) => {
    const doc = valid();
    mutate(doc);
    const error = errorOf(() => parseProject(JSON.stringify(doc)));
    expect(error.code).toBe('invalidData');
    expect(error.detail).toMatch(message);
  });

  it('names the glyph in errors', () => {
    const doc = valid();
    doc.glyphs[1].pixels[0] = '.#';
    expect(errorOf(() => parseProject(JSON.stringify(doc))).detail).toContain('U+0041');
  });
});

describe('lenient parts', () => {
  it('fills missing meta fields and optional glyph fields, and adds a missing space', () => {
    const doc = fontToJson(sampleFont()) as unknown as Record<string, any>;
    delete doc.meta.copyright;
    doc.glyphs = doc.glyphs.filter((g: any) => g.codepoint !== SPACE);
    delete doc.glyphs[0].leftBearing;
    delete doc.glyphs[0].advanceAdjust;
    const font = parseProject(JSON.stringify(doc));
    expect(font.meta.copyright).toBe('');
    expect(getGlyph(font, SPACE)).toBeDefined();
    expect(getGlyph(font, 0x41)).toMatchObject({ leftBearing: 0, advanceAdjust: 0 });
  });
});

describe('projectFileName', () => {
  it('derives a safe name from the family name', () => {
    expect(projectFileName(sampleFont())).toBe('Tiny Sans.pixio');
    expect(projectFileName(createFont({ meta: { familyName: ' a/b:c ' }, codepoints: [] }))).toBe(
      'abc.pixio',
    );
    expect(projectFileName(createFont({ meta: { familyName: '' }, codepoints: [] }))).toBe(
      'Untitled.pixio',
    );
  });
});

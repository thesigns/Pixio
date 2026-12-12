import { parse } from 'opentype.js';
import { describe, expect, it } from 'vitest';
import { bitmapFromRows } from '../src/core/bitmap';
import { type Font, createFont, getGlyph, setGlyph, setMeta, setMetrics } from '../src/core/font';
import { tableChecksum } from '../src/export/binary';
import { UNITS_PER_PIXEL, buildTtf, fontRevision, postScriptName } from '../src/export/ttf';

const U = UNITS_PER_PIXEL;
const DATE = new Date('2026-01-02T03:04:05Z');

function makeFont(): Font {
  let font = createFont({
    meta: { familyName: 'Pixio Test', designer: 'Tester', version: '1.2' },
    metrics: { cellHeight: 8, baseline: 2, xHeight: 3, capHeight: 5, letterSpacing: 1 },
    codepoints: [0x48, 0x69, 0x142, 0x1f600],
  });
  const H = ['.....', '#...#', '#...#', '#####', '#...#', '#...#', '.....', '.....'];
  font = setGlyph(font, { ...getGlyph(font, 0x48)!, bitmap: bitmapFromRows(H) });
  font = setGlyph(font, {
    ...getGlyph(font, 0x69)!,
    leftBearing: 1,
    advanceAdjust: 1,
    bitmap: bitmapFromRows(['.', '#', '.', '#', '#', '#', '.', '.']),
  });
  font = setGlyph(font, {
    ...getGlyph(font, 0x142)!,
    bitmap: bitmapFromRows(['.#.', '.#.', '.##', '##.', '.#.', '.#.', '...', '...']),
  });
  return font;
}

const toBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

describe('names', () => {
  it('builds sanitized PostScript names', () => {
    const meta = createFont().meta;
    expect(postScriptName({ ...meta, familyName: 'Pixio Sans', styleName: 'Regular' })).toBe(
      'PixioSans-Regular',
    );
    expect(postScriptName({ ...meta, familyName: 'Żółć Łódź!', styleName: 'Bold Italic' })).toBe(
      'ZolcLodz-BoldItalic',
    );
    expect(postScriptName({ ...meta, familyName: '', styleName: '' })).toBe('Untitled-Regular');
    expect(postScriptName({ ...meta, familyName: 'x'.repeat(80) })).toHaveLength(63);
  });

  it('parses the font revision', () => {
    expect(fontRevision('1.000')).toBe(1);
    expect(fontRevision('2.5 beta')).toBe(2.5);
    expect(fontRevision('v3')).toBe(1);
  });
});

describe('buildTtf', () => {
  const font = makeFont();
  const bytes = buildTtf(font, { date: DATE });
  const otf = parse(toBuffer(bytes));

  it('is deterministic for a fixed date', () => {
    expect(buildTtf(font, { date: DATE })).toEqual(bytes);
  });

  it('has a valid sfnt structure and checksums', () => {
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0)).toBe(0x00010000);
    const numTables = view.getUint16(4);
    const tags: string[] = [];
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + 16 * i;
      const tag = String.fromCharCode(...bytes.subarray(rec, rec + 4));
      tags.push(tag);
      const offset = view.getUint32(rec + 8);
      const length = view.getUint32(rec + 12);
      expect(offset % 4, tag).toBe(0);
      const data = bytes.slice(offset, offset + length);
      if (tag === 'head') data.fill(0, 8, 12); // checkSumAdjustment is excluded
      expect(tableChecksum(data), tag).toBe(view.getUint32(rec + 4));
    }
    expect(tags).toEqual([
      'OS/2',
      'cmap',
      'glyf',
      'head',
      'hhea',
      'hmtx',
      'loca',
      'maxp',
      'name',
      'post',
    ]);
    expect(tableChecksum(bytes)).toBe(0xb1b0afba);
  });

  it('writes vertical metrics so that 1em is the cell height', () => {
    expect(otf.unitsPerEm).toBe(8 * U);
    expect(otf.ascender).toBe(6 * U);
    expect(otf.descender).toBe(-2 * U);
    expect(otf.tables.os2.sTypoAscender).toBe(6 * U);
    expect(otf.tables.os2.sTypoDescender).toBe(-2 * U);
    expect(otf.tables.os2.sTypoLineGap).toBe(0);
    expect(otf.tables.os2.usWinAscent).toBe(6 * U);
    expect(otf.tables.os2.usWinDescent).toBe(2 * U);
    expect(otf.tables.os2.sxHeight).toBe(3 * U);
    expect(otf.tables.os2.sCapHeight).toBe(5 * U);
    expect(otf.tables.os2.fsSelection & 0xc0).toBe(0xc0); // REGULAR | USE_TYPO_METRICS
    expect(otf.tables.head.lowestRecPPEM).toBe(8);
    expect(otf.tables.head.indexToLocFormat).toBe(1);
  });

  it('writes the names', () => {
    expect(otf.names.windows?.fontFamily?.en ?? otf.names.fontFamily?.en).toBe('Pixio Test');
    const names = otf.names.windows ?? otf.names;
    expect(names.fontSubfamily.en).toBe('Regular');
    expect(names.fullName.en).toBe('Pixio Test Regular');
    expect(names.postScriptName.en).toBe('PixioTest-Regular');
    expect(names.version.en).toBe('Version 1.200');
    expect(names.designer.en).toBe('Tester');
    expect(names.license.en).toBe('SIL Open Font License 1.1');
  });

  it('maps characters, including astral ones and the no-break space', () => {
    expect(otf.numGlyphs).toBe(font.glyphs.size + 1);
    expect(otf.glyphs.get(0).name ?? '.notdef').toBeTruthy();
    for (const cp of [0x20, 0x48, 0x69, 0x142, 0x1f600]) {
      const glyph = otf.charToGlyph(String.fromCodePoint(cp));
      expect(glyph.index, cp.toString(16)).toBeGreaterThan(0);
      expect(glyph.unicodes ?? [glyph.unicode]).toContain(cp);
    }
    expect(otf.charToGlyph('\u00a0').index).toBe(otf.charToGlyph(' ').index);
    expect(otf.charToGlyph('Q').index).toBe(0); // missing → .notdef
  });

  it('writes advances and side bearings from the model', () => {
    const adv = (ch: string) => otf.charToGlyph(ch).advanceWidth;
    expect(adv('H')).toBe(6 * U); // 5 + spacing 1
    expect(adv('i')).toBe(4 * U); // 1 + 1 + spacing 1 + adjust 1
    expect(adv(' ')).toBe(4 * U); // space width 3 + 1
    expect(otf.charToGlyph('i').leftSideBearing).toBe(1 * U);
    expect(otf.glyphs.get(0).advanceWidth).toBe(5 * U); // .notdef: 4 px + spacing
  });

  it('writes outlines with corner points only, positioned on the pixel grid', () => {
    const H = otf.charToGlyph('H');
    const box = H.getBoundingBox();
    expect([box.x1, box.y1, box.x2, box.y2]).toEqual([0, 0, 5 * U, 5 * U]);
    const commands = H.path.commands;
    expect(commands.every((c: any) => c.type === 'M' || c.type === 'L' || c.type === 'Z')).toBe(
      true,
    );
    // H is one contour with 12 corners.
    expect(commands.filter((c: any) => c.type === 'M')).toHaveLength(1);
    const corners = new Set<string>(
      commands.filter((c: any) => c.type !== 'Z').map((c: any) => `${c.x},${c.y}`),
    );
    expect(corners.size).toBe(12);
    expect([...corners].every((p) => p.split(',').every((v) => Number(v) % U === 0))).toBe(true);
    // i has a dot and a stem.
    expect(otf.charToGlyph('i').path.commands.filter((c: any) => c.type === 'M')).toHaveLength(2);
    // Empty glyphs have no outline.
    expect(otf.charToGlyph(' ').path.commands).toHaveLength(0);
  });

  it('marks monospace fonts as fixed pitch', () => {
    const mono = parse(
      toBuffer(buildTtf(setMetrics(font, { mode: 'monospace', monoAdvance: 7 }), { date: DATE })),
    );
    expect(mono.tables.post.isFixedPitch).toBe(1);
    expect(mono.tables.os2.panose[4] ?? mono.tables.os2.panose).toBeTruthy();
    for (const ch of ['H', 'i', ' ', 'ł']) expect(mono.charToGlyph(ch).advanceWidth).toBe(7 * U);
  });

  it('handles non-standard styles and extreme sizes', () => {
    const condensed = parse(
      toBuffer(buildTtf(setMeta(font, { styleName: 'Condensed' }), { date: DATE })),
    );
    const names = condensed.names.windows ?? condensed.names;
    expect(names.fontFamily.en).toBe('Pixio Test Condensed');
    expect(names.preferredFamily.en).toBe('Pixio Test');
    expect(names.preferredSubfamily.en).toBe('Condensed');

    for (const cellHeight of [1, 128]) {
      const big = createFont({ metrics: { cellHeight, baseline: 0, xHeight: 1, capHeight: 1 } });
      const parsed = parse(toBuffer(buildTtf(big, { date: DATE })));
      expect(parsed.unitsPerEm).toBe(cellHeight * U);
    }
  });
});

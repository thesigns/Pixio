import { parse } from 'opentype.js';
import { describe, expect, it } from 'vitest';
import decompress from 'wawoff2/decompress.js';
import { bitmapFromRows } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph } from '../src/core/font';
import { buildFontFiles, cssSnippet } from '../src/export';
import { readSfnt } from '../src/export/sfnt';
import { buildTtf } from '../src/export/ttf';
import { buildWoff } from '../src/export/woff';
import { buildWoff2 } from '../src/export/woff2';

const DATE = new Date('2026-01-02T03:04:05Z');
const base = createFont({ meta: { familyName: "Pixio's Test", version: '2.5' } });
const font = setGlyph(base, {
  ...getGlyph(base, 0x41)!,
  bitmap: bitmapFromRows(
    Array.from({ length: 12 }, (_, y) => (y > 2 && y < 9 ? '#...#' : '.....')),
  ),
});
const ttf = buildTtf(font, { date: DATE });

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe('WOFF', () => {
  it('wraps every TTF table, compressed or stored, and decodes back', async () => {
    const woff = await buildWoff(ttf);
    const view = new DataView(woff.buffer);
    expect(String.fromCharCode(...woff.subarray(0, 4))).toBe('wOFF');
    expect(view.getUint32(4)).toBe(0x00010000);
    expect(view.getUint32(8)).toBe(woff.length);
    expect(view.getUint16(20)).toBe(2); // major version from 2.5
    expect(view.getUint16(22)).toBe(500);

    const source = readSfnt(ttf).tables;
    const numTables = view.getUint16(12);
    expect(numTables).toBe(source.length);
    let sfntSize = 12 + 16 * numTables;
    for (let i = 0; i < numTables; i++) {
      const entry = 44 + 20 * i;
      const tag = String.fromCharCode(...woff.subarray(entry, entry + 4));
      const offset = view.getUint32(entry + 4);
      const compLength = view.getUint32(entry + 8);
      const origLength = view.getUint32(entry + 12);
      expect(offset % 4, tag).toBe(0);
      const original = source.find((t) => t.tag === tag)!;
      expect(origLength).toBe(original.data.length);
      expect(view.getUint32(entry + 16)).toBe(original.checksum);
      const stored = woff.subarray(offset, offset + compLength);
      const data = compLength < origLength ? await inflate(stored) : stored;
      expect(Array.from(data), tag).toEqual(Array.from(original.data));
      sfntSize += Math.ceil(origLength / 4) * 4;
    }
    expect(view.getUint32(16)).toBe(sfntSize);
    expect(woff.length).toBeLessThan(ttf.length);
  });

  it('is readable by opentype.js', async () => {
    const woff = await buildWoff(ttf);
    const parsed = parse(woff.buffer.slice(0) as ArrayBuffer);
    expect(parsed.charToGlyph('A').advanceWidth).toBe(6 * 128);
  });
});

describe('WOFF2', () => {
  it('compresses with the woff2 encoder and round-trips to an equivalent font', async () => {
    const woff2 = await buildWoff2(ttf);
    expect(String.fromCharCode(...woff2.subarray(0, 4))).toBe('wOF2');
    expect(woff2.length).toBeLessThan(ttf.length);
    const back = await decompress(woff2);
    const parsed = parse(
      back.buffer.slice(back.byteOffset, back.byteOffset + back.byteLength) as ArrayBuffer,
    );
    expect(parsed.unitsPerEm).toBe(12 * 128);
    expect(parsed.charToGlyph('A').path.commands.filter((c: any) => c.type === 'M')).toHaveLength(
      2,
    );
  });
});

describe('buildFontFiles and cssSnippet', () => {
  it('builds the chosen formats with PostScript file names', async () => {
    const files = await buildFontFiles(font, ['ttf', 'woff2'], DATE);
    expect(files.map((f) => f.fileName)).toEqual([
      'PixiosTest-Regular.woff2',
      'PixiosTest-Regular.ttf',
    ]);
    expect(files[1]!.bytes).toEqual(ttf);
  });

  it('writes an escaped @font-face rule', () => {
    const css = cssSnippet(font, [
      { format: 'woff2', fileName: 'A.woff2' },
      { format: 'ttf', fileName: 'A.ttf' },
    ]);
    expect(css).toContain("font-family: 'Pixio\\'s Test';");
    expect(css).toContain("src: url('A.woff2') format('woff2'),");
    expect(css).toContain("url('A.ttf') format('truetype');");
    expect(css).toContain('font-size: 12px;');
  });
});

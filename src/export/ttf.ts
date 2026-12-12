import type { Bitmap } from '../core/bitmap';
import { type Font, type FontMeta, SPACE, sortedGlyphs } from '../core/font';
import { advanceWidth } from '../core/metrics';
import { notdefAdvance, notdefBitmap } from '../core/notdef';
import { ByteWriter, tableChecksum, utf16be } from './binary';
import { type Contour, traceBitmap } from './outline';

/** Font units per pixel (fixed): 1em = cellHeight pixels. */
export const UNITS_PER_PIXEL = 128;
/** Largest advance that fits in uint16 font units. */
const MAX_ADVANCE_PX = Math.floor(0xffff / UNITS_PER_PIXEL);
const VENDOR_ID = 'NONE';
const NBSP = 0xa0;

export interface TtfOptions {
  /** Created/modified timestamp written to `head` (default: now). */
  date?: Date;
}

/** A glyph prepared for writing, in font units. */
interface OutGlyph {
  codepoint: number | null;
  contours: Contour[];
  advance: number;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  points: number;
}

// --- Names ---------------------------------------------------------------------

const RIBBI = ['Regular', 'Bold', 'Italic', 'Bold Italic'];

/** PostScript name: `Family-Style` restricted to `[A-Za-z0-9-]`, at most 63 characters. */
export function postScriptName(meta: FontMeta): string {
  const clean = (text: string): string =>
    text
      .normalize('NFD')
      .replace(/ł/g, 'l')
      .replace(/Ł/g, 'L')
      .replace(/[^A-Za-z0-9]/g, '');
  const family = clean(meta.familyName) || 'Untitled';
  const style = clean(meta.styleName) || 'Regular';
  return `${family}-${style}`.slice(0, 63);
}

/** `head.fontRevision` and the "Version x.yyy" string from the free-form version field. */
export function fontRevision(version: string): number {
  const match = /^\s*(\d+(?:\.\d+)?)/.exec(version);
  const value = match ? Number(match[1]) : 1;
  return Math.min(32767, Math.round(value * 1000) / 1000);
}

interface StyleInfo {
  bold: boolean;
  italic: boolean;
  /** True when the style is one of the four standard (RIBBI) styles. */
  standard: boolean;
  style: string;
}

function styleInfo(meta: FontMeta): StyleInfo {
  const style = meta.styleName.trim() || 'Regular';
  const lower = style.toLowerCase();
  return {
    bold: /\bbold\b/.test(lower),
    italic: /\b(italic|oblique)\b/.test(lower),
    standard: RIBBI.some((s) => s.toLowerCase() === lower),
    style,
  };
}

// --- Glyphs ----------------------------------------------------------------------

function outGlyph(
  codepoint: number | null,
  bitmap: Bitmap,
  leftBearing: number,
  baseline: number,
  advancePx: number,
): OutGlyph {
  const contours = traceBitmap(bitmap).map((contour) =>
    contour.map((p) => ({
      x: (leftBearing + p.x) * UNITS_PER_PIXEL,
      y: (p.y - baseline) * UNITS_PER_PIXEL,
    })),
  );
  let xMin = 0;
  let yMin = 0;
  let xMax = 0;
  let yMax = 0;
  const all = contours.flat();
  if (all.length > 0) {
    xMin = Math.min(...all.map((p) => p.x));
    yMin = Math.min(...all.map((p) => p.y));
    xMax = Math.max(...all.map((p) => p.x));
    yMax = Math.max(...all.map((p) => p.y));
  }
  return {
    codepoint,
    contours,
    advance: Math.min(MAX_ADVANCE_PX, Math.max(0, advancePx)) * UNITS_PER_PIXEL,
    xMin,
    yMin,
    xMax,
    yMax,
    points: all.length,
  };
}

function prepareGlyphs(font: Font): OutGlyph[] {
  const { metrics } = font;
  return [
    outGlyph(null, notdefBitmap(metrics), 0, metrics.baseline, notdefAdvance(metrics)),
    ...sortedGlyphs(font).map((g) =>
      outGlyph(g.codepoint, g.bitmap, g.leftBearing, metrics.baseline, advanceWidth(metrics, g)),
    ),
  ];
}

/** Encodes a simple glyph (on-curve points only, no instructions). Empty glyphs are zero bytes. */
function encodeGlyph(glyph: OutGlyph): Uint8Array {
  if (glyph.contours.length === 0) return new Uint8Array(0);
  const w = new ByteWriter();
  w.i16(glyph.contours.length).i16(glyph.xMin).i16(glyph.yMin).i16(glyph.xMax).i16(glyph.yMax);
  let end = -1;
  for (const contour of glyph.contours) {
    end += contour.length;
    w.u16(end);
  }
  w.u16(0); // instructionLength

  const flags: number[] = [];
  const xs = new ByteWriter();
  const ys = new ByteWriter();
  let px = 0;
  let py = 0;
  for (const point of glyph.contours.flat()) {
    let flag = 0x01; // ON_CURVE_POINT
    const dx = point.x - px;
    const dy = point.y - py;
    if (dx === 0)
      flag |= 0x10; // X_IS_SAME
    else if (Math.abs(dx) <= 255) {
      flag |= 0x02 | (dx > 0 ? 0x10 : 0); // X_SHORT_VECTOR, positive
      xs.u8(Math.abs(dx));
    } else xs.i16(dx);
    if (dy === 0)
      flag |= 0x20; // Y_IS_SAME
    else if (Math.abs(dy) <= 255) {
      flag |= 0x04 | (dy > 0 ? 0x20 : 0);
      ys.u8(Math.abs(dy));
    } else ys.i16(dy);
    flags.push(flag);
    px = point.x;
    py = point.y;
  }
  // Run-length encode repeated flags.
  for (let i = 0; i < flags.length;) {
    let run = 1;
    while (i + run < flags.length && flags[i + run] === flags[i] && run < 256) run++;
    if (run > 1) w.u8(flags[i]! | 0x08).u8(run - 1);
    else w.u8(flags[i]!);
    i += run;
  }
  return w.bytes(xs.toBytes()).bytes(ys.toBytes()).align(4).toBytes();
}

// --- Character map ---------------------------------------------------------------------

interface Mapping {
  codepoint: number;
  glyph: number;
}

function cmapMappings(glyphs: OutGlyph[]): Mapping[] {
  const mappings: Mapping[] = [];
  glyphs.forEach((g, index) => {
    if (g.codepoint !== null) mappings.push({ codepoint: g.codepoint, glyph: index });
  });
  // A no-break space falls back to the space glyph.
  const space = mappings.find((m) => m.codepoint === SPACE);
  if (space && !mappings.some((m) => m.codepoint === NBSP))
    mappings.push({ codepoint: NBSP, glyph: space.glyph });
  return mappings.sort((a, b) => a.codepoint - b.codepoint);
}

/** Runs where both the codepoint and the glyph index increase by one. */
function groups(mappings: Mapping[]): { start: number; end: number; glyph: number }[] {
  const result: { start: number; end: number; glyph: number }[] = [];
  for (const m of mappings) {
    const last = result[result.length - 1];
    if (last && m.codepoint === last.end + 1 && m.glyph === last.glyph + (m.codepoint - last.start))
      last.end++;
    else result.push({ start: m.codepoint, end: m.codepoint, glyph: m.glyph });
  }
  return result;
}

function cmapFormat4(mappings: Mapping[]): Uint8Array {
  const segments = groups(mappings.filter((m) => m.codepoint < 0xffff));
  segments.push({ start: 0xffff, end: 0xffff, glyph: 0 }); // required final segment → .notdef
  const segCount = segments.length;
  const entrySelector = Math.floor(Math.log2(segCount));
  const searchRange = 2 * 2 ** entrySelector;
  const w = new ByteWriter();
  w.u16(4)
    .u16(16 + 8 * segCount)
    .u16(0);
  w.u16(segCount * 2)
    .u16(searchRange)
    .u16(entrySelector)
    .u16(segCount * 2 - searchRange);
  for (const s of segments) w.u16(s.end);
  w.u16(0); // reservedPad
  for (const s of segments) w.u16(s.start);
  for (const s of segments) w.u16(s.start === 0xffff ? 1 : (s.glyph - s.start + 0x10000) % 0x10000);
  for (let i = 0; i < segCount; i++) w.u16(0); // idRangeOffset
  return w.toBytes();
}

function cmapFormat12(mappings: Mapping[]): Uint8Array {
  const list = groups(mappings);
  const w = new ByteWriter();
  w.u16(12)
    .u16(0)
    .u32(16 + 12 * list.length)
    .u32(0)
    .u32(list.length);
  for (const g of list) w.u32(g.start).u32(g.end).u32(g.glyph);
  return w.toBytes();
}

function cmapTable(mappings: Mapping[]): Uint8Array {
  const format4 = cmapFormat4(mappings);
  const needs12 = mappings.some((m) => m.codepoint > 0xffff);
  const format12 = needs12 ? cmapFormat12(mappings) : null;
  const records: [platform: number, encoding: number, table: Uint8Array][] = format12
    ? [
        [0, 3, format4],
        [0, 4, format12],
        [3, 1, format4],
        [3, 10, format12],
      ]
    : [
        [0, 3, format4],
        [3, 1, format4],
      ];
  const w = new ByteWriter();
  w.u16(0).u16(records.length);
  const offset4 = 4 + 8 * records.length;
  const offset12 = offset4 + format4.length;
  for (const [platform, encoding, table] of records) {
    w.u16(platform)
      .u16(encoding)
      .u32(table === format4 ? offset4 : offset12);
  }
  w.bytes(format4);
  if (format12) w.bytes(format12);
  return w.toBytes();
}

// --- OS/2 helpers --------------------------------------------------------------------

/** [bit, first, last] of the OS/2 Unicode ranges Pixio fonts are likely to touch. */
const UNICODE_RANGES: readonly [number, number, number][] = [
  [0, 0x0000, 0x007f],
  [1, 0x0080, 0x00ff],
  [2, 0x0100, 0x017f],
  [3, 0x0180, 0x024f],
  [4, 0x0250, 0x02af],
  [5, 0x02b0, 0x02ff],
  [6, 0x0300, 0x036f],
  [7, 0x0370, 0x03ff],
  [9, 0x0400, 0x04ff],
  [31, 0x2000, 0x206f],
  [32, 0x2070, 0x209f],
  [33, 0x20a0, 0x20cf],
  [35, 0x2100, 0x214f],
  [36, 0x2150, 0x218f],
  [37, 0x2190, 0x21ff],
  [38, 0x2200, 0x22ff],
  [43, 0x2500, 0x257f],
  [44, 0x2580, 0x259f],
  [45, 0x25a0, 0x25ff],
  [46, 0x2600, 0x26ff],
  [47, 0x2700, 0x27bf],
  [60, 0xe000, 0xf8ff],
  [57, 0x10000, 0x10ffff],
];

function unicodeRanges(codepoints: number[]): [number, number, number, number] {
  const bits = [0, 0, 0, 0];
  for (const [bit, first, last] of UNICODE_RANGES) {
    if (codepoints.some((cp) => cp >= first && cp <= last)) bits[bit >> 5]! |= 1 << (bit & 31);
  }
  return bits.map((b) => b >>> 0) as [number, number, number, number];
}

function codePageRange(codepoints: number[]): number {
  const has = (first: number, last: number): boolean =>
    codepoints.some((cp) => cp >= first && cp <= last);
  let bits = 0;
  if (has(0x20, 0xff)) bits |= 1 << 0; // 1252 Latin 1
  if (has(0x100, 0x17f)) bits |= 1 << 1; // 1250 Latin 2: Eastern Europe
  if (has(0x400, 0x4ff)) bits |= 1 << 2; // 1251 Cyrillic
  if (has(0x370, 0x3ff)) bits |= 1 << 3; // 1253 Greek
  return bits >>> 0;
}

// --- Font ------------------------------------------------------------------------------

/** Builds a TrueType (glyf) font from the project. See SPEC §8. */
export function buildTtf(font: Font, options: TtfOptions = {}): Uint8Array {
  const { metrics, meta } = font;
  const U = UNITS_PER_PIXEL;
  const unitsPerEm = metrics.cellHeight * U;
  const ascender = (metrics.cellHeight - metrics.baseline) * U;
  const descender = -metrics.baseline * U;
  const date = options.date ?? new Date();
  const mono = metrics.mode === 'monospace';
  const style = styleInfo(meta);
  const revision = fontRevision(meta.version);
  const versionString = `Version ${revision.toFixed(3)}`;
  const psName = postScriptName(meta);

  const glyphs = prepareGlyphs(font);
  const inked = glyphs.filter((g) => g.contours.length > 0);
  const codepoints = glyphs.flatMap((g) => (g.codepoint === null ? [] : [g.codepoint]));
  const bbox = {
    xMin: Math.min(0, ...inked.map((g) => g.xMin)),
    yMin: Math.min(0, ...inked.map((g) => g.yMin)),
    xMax: Math.max(0, ...inked.map((g) => g.xMax)),
    yMax: Math.max(0, ...inked.map((g) => g.yMax)),
  };

  // glyf + loca
  const glyf = new ByteWriter();
  const loca = new ByteWriter();
  for (const g of glyphs) {
    loca.u32(glyf.size);
    glyf.bytes(encodeGlyph(g));
  }
  loca.u32(glyf.size);

  // head
  const macStyle = (style.bold ? 1 : 0) | (style.italic ? 2 : 0);
  const head = new ByteWriter()
    .u16(1)
    .u16(0)
    .fixed(revision)
    .u32(0) // checkSumAdjustment, set below
    .u32(0x5f0f3cf5)
    .u16(0x000b) // baseline at y=0, lsb at x=xMin, integer ppem
    .u16(unitsPerEm)
    .dateTime(date)
    .dateTime(date)
    .i16(bbox.xMin)
    .i16(bbox.yMin)
    .i16(bbox.xMax)
    .i16(bbox.yMax)
    .u16(macStyle)
    .u16(metrics.cellHeight) // lowestRecPPEM
    .i16(2)
    .i16(1) // long loca offsets
    .i16(0);

  // hhea
  const hhea = new ByteWriter()
    .u16(1)
    .u16(0)
    .i16(ascender)
    .i16(descender)
    .i16(0)
    .u16(Math.max(...glyphs.map((g) => g.advance)))
    .i16(inked.length ? Math.min(...inked.map((g) => g.xMin)) : 0)
    .i16(inked.length ? Math.min(...inked.map((g) => g.advance - g.xMax)) : 0)
    .i16(inked.length ? Math.max(...inked.map((g) => g.xMax)) : 0)
    .i16(1) // caretSlopeRise
    .i16(0)
    .i16(0);
  for (let i = 0; i < 4; i++) hhea.i16(0);
  hhea.i16(0).u16(glyphs.length);

  // hmtx
  const hmtx = new ByteWriter();
  for (const g of glyphs) hmtx.u16(g.advance).i16(g.contours.length ? g.xMin : 0);

  // maxp
  const maxp = new ByteWriter()
    .u32(0x00010000)
    .u16(glyphs.length)
    .u16(Math.max(0, ...glyphs.map((g) => g.points)))
    .u16(Math.max(0, ...glyphs.map((g) => g.contours.length)))
    .u16(0)
    .u16(0)
    .u16(1); // maxZones
  for (let i = 0; i < 8; i++) maxp.u16(0);

  // OS/2
  const advances = glyphs.map((g) => g.advance).filter((a) => a > 0);
  const avgWidth = advances.length
    ? Math.round(advances.reduce((a, b) => a + b, 0) / advances.length)
    : 0;
  const scripts = Math.round(unitsPerEm * 0.65);
  const panose = mono ? [2, 0, 0, 0, 9, 0, 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const fsSelection =
    (style.italic ? 1 << 0 : 0) |
    (style.bold ? 1 << 5 : 0) |
    (!style.bold && !style.italic ? 1 << 6 : 0) |
    (1 << 7); // USE_TYPO_METRICS
  const bmp = codepoints.filter((cp) => cp <= 0xffff);
  const os2 = new ByteWriter()
    .u16(4)
    .i16(avgWidth)
    .u16(style.bold ? 700 : 400)
    .u16(5) // medium width
    .u16(0) // installable embedding
    .i16(scripts)
    .i16(scripts)
    .i16(0)
    .i16(Math.round(unitsPerEm * 0.14))
    .i16(scripts)
    .i16(scripts)
    .i16(0)
    .i16(Math.round(unitsPerEm * 0.48))
    .i16(U) // strikeout: one pixel thick, through the middle of the x-height
    .i16((Math.floor(metrics.xHeight / 2) + 1) * U)
    .i16(0);
  for (const b of panose) os2.u8(b);
  for (const r of unicodeRanges(codepoints)) os2.u32(r);
  os2
    .tag(VENDOR_ID)
    .u16(fsSelection)
    .u16(bmp.length ? Math.min(...bmp) : 0)
    .u16(bmp.length ? Math.max(...bmp) : 0)
    .i16(ascender)
    .i16(descender)
    .i16(0)
    .u16(Math.max(ascender, bbox.yMax))
    .u16(Math.max(-descender, -bbox.yMin))
    .u32(codePageRange(codepoints))
    .u32(0)
    .i16(metrics.xHeight * U)
    .i16(metrics.capHeight * U)
    .u16(0)
    .u16(SPACE)
    .u16(1);

  // name
  const names: [number, string][] = [
    [0, meta.copyright],
    [1, style.standard ? meta.familyName : `${meta.familyName} ${style.style}`],
    [2, style.standard ? style.style : 'Regular'],
    [3, `${revision.toFixed(3)};${VENDOR_ID};${psName}`],
    [4, `${meta.familyName} ${style.style}`],
    [5, versionString],
    [6, psName],
    [9, meta.designer],
    [13, meta.license],
    [14, meta.licenseUrl],
    ...(style.standard
      ? []
      : ([
          [16, meta.familyName],
          [17, style.style],
        ] as [number, string][])),
  ];
  const records = names
    .filter(([, text]) => text.trim() !== '')
    .map(([id, text]) => [id, utf16be(text)] as const);
  const name = new ByteWriter()
    .u16(0)
    .u16(records.length)
    .u16(6 + 12 * records.length);
  let stringOffset = 0;
  for (const [id, bytes] of records) {
    name.u16(3).u16(1).u16(0x409).u16(id).u16(bytes.length).u16(stringOffset);
    stringOffset += bytes.length;
  }
  for (const [, bytes] of records) name.bytes(bytes);

  // post
  const post = new ByteWriter()
    .u32(0x00030000)
    .fixed(0)
    .i16(-U) // underline: one pixel, one row below the baseline row
    .i16(U)
    .u32(mono ? 1 : 0)
    .u32(0)
    .u32(0)
    .u32(0)
    .u32(0);

  return assemble({
    'OS/2': os2.toBytes(),
    cmap: cmapTable(cmapMappings(glyphs)),
    glyf: glyf.toBytes(),
    head: head.toBytes(),
    hhea: hhea.toBytes(),
    hmtx: hmtx.toBytes(),
    loca: loca.toBytes(),
    maxp: maxp.toBytes(),
    name: name.toBytes(),
    post: post.toBytes(),
  });
}

/** Writes the sfnt container: table directory, 4-byte aligned tables, checksums. */
function assemble(tables: Record<string, Uint8Array>): Uint8Array {
  const tags = Object.keys(tables).sort();
  const numTables = tags.length;
  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = 16 * 2 ** entrySelector;
  const w = new ByteWriter();
  w.u32(0x00010000)
    .u16(numTables)
    .u16(searchRange)
    .u16(entrySelector)
    .u16(numTables * 16 - searchRange);

  let offset = 12 + 16 * numTables;
  let headOffset = 0;
  for (const tag of tags) {
    const data = tables[tag]!;
    if (tag === 'head') headOffset = offset;
    w.tag(tag).u32(tableChecksum(data)).u32(offset).u32(data.length);
    offset += Math.ceil(data.length / 4) * 4;
  }
  for (const tag of tags) w.bytes(tables[tag]!).align(4);

  const bytes = w.toBytes();
  const adjustment = (0xb1b0afba - tableChecksum(bytes)) >>> 0;
  new DataView(bytes.buffer).setUint32(headOffset + 8, adjustment);
  return bytes;
}

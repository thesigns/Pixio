import { beforeEach, describe, expect, it } from 'vitest';
import { PixioApiError, createPixioApi, resolveRef } from '../src/automation/api';
import { createFont } from '../src/core/font';
import { DocumentStore } from '../src/core/store';
import { Editor } from '../src/editor/editor';

function setup(active = true) {
  const store = new DocumentStore(createFont());
  const editor = new Editor(store, null);
  const host = {
    store,
    editor,
    active,
    isActive: () => host.active,
    newProject: (font: ReturnType<typeof createFont>) => store.load(font),
  };
  return { store, editor, host, api: createPixioApi(host) };
}

const A = ['............', '..#.', '.#.#', '#...#'];
const rows = (width: number, height = 12, fill = '.') =>
  Array.from({ length: height }, () => fill.repeat(width));

describe('resolveRef', () => {
  it('accepts characters, U+ codes and numbers', () => {
    expect(resolveRef('a')).toBe(0x61);
    expect(resolveRef('ł')).toBe(0x142);
    expect(resolveRef('U+0142')).toBe(0x142);
    expect(resolveRef('u+41')).toBe(0x41);
    expect(resolveRef(0x41)).toBe(0x41);
    expect(resolveRef('😀')).toBe(0x1f600);
  });

  it('rejects anything else', () => {
    for (const bad of ['ab', '', 'U+', 'U+D800', 0x110000, -1, 1.5]) {
      expect(() => resolveRef(bad), String(bad)).toThrow(PixioApiError);
    }
  });
});

describe('pixio API', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('exposes a version and help', () => {
    expect(ctx.api.apiVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ctx.api.help()).toContain('setGlyph');
  });

  it('sets a glyph as one undo step and reads it back', () => {
    const pixels = rows(4);
    pixels[3] = '.##.';
    ctx.api.setGlyph('A', { pixels, leftBearing: 1 });
    const glyph = ctx.api.getGlyph('A')!;
    expect(glyph).toMatchObject({
      char: 'A',
      codepoint: 0x41,
      width: 4,
      leftBearing: 1,
      advanceAdjust: 0,
    });
    expect(glyph.pixels[3]).toBe('.##.');
    expect(glyph.advance).toBe(6); // 1 + 4 + letterSpacing 1
    expect(ctx.store.peekUndo()?.glyph).toBe(0x41);
    expect(ctx.api.undo()).toBe(true);
    expect(ctx.api.getGlyph('A')!.width).toBe(5);
  });

  it('creates missing glyphs and keeps existing spacing when omitted', () => {
    ctx.api.setGlyph('ł', { pixels: rows(3) });
    expect(ctx.api.getGlyph(0x142)?.width).toBe(3);
    ctx.api.setGlyph('A', { pixels: rows(2), advanceAdjust: 2 });
    ctx.api.setGlyph('A', { pixels: rows(3) });
    expect(ctx.api.getGlyph('A')?.advanceAdjust).toBe(2);
  });

  it('accepts zero-width glyphs', () => {
    ctx.api.setGlyph('U+200B', { pixels: [] });
    expect(ctx.api.getGlyph('U+200B')?.width).toBe(0);
  });

  it('validates pixel rows with descriptive errors', () => {
    expect(() => ctx.api.setGlyph('A', { pixels: A })).toThrow(/expected 12 rows/);
    const ragged = rows(3);
    ragged[5] = '....';
    expect(() => ctx.api.setGlyph('A', { pixels: ragged })).toThrow(/row 5 has length 4/);
    const bad = rows(3);
    bad[0] = '.x.';
    expect(() => ctx.api.setGlyph('A', { pixels: bad })).toThrow(/"\." and "#"/);
    expect(() => ctx.api.setGlyph('A', { pixels: rows(3), leftBearing: 0.5 })).toThrow(/integer/);
    expect(() => ctx.api.setGlyph('A', { pixels: rows(256) })).toThrow(PixioApiError);
  });

  it('applies setGlyphs atomically in one step', () => {
    const before = ctx.store.font;
    expect(() => ctx.api.setGlyphs({ A: { pixels: rows(3) }, B: { pixels: A } })).toThrow(
      /U\+0042/,
    );
    expect(ctx.store.font).toBe(before);

    ctx.api.setGlyphs({ A: { pixels: rows(3, 12, '#') }, 'U+0042': { pixels: rows(2) } });
    expect(ctx.api.getGlyph('A')?.width).toBe(3);
    expect(ctx.api.getGlyph('B')?.width).toBe(2);
    ctx.api.undo();
    expect(ctx.store.font).toBe(before);
  });

  it('lists glyphs with their state', () => {
    ctx.api.setGlyph('A', { pixels: rows(3, 12, '#') });
    const list = ctx.api.listGlyphs();
    expect(list).toHaveLength(95);
    expect(list.find((g) => g.char === 'A')).toEqual({
      char: 'A',
      codepoint: 0x41,
      width: 3,
      state: 'drawn',
    });
    expect(list.find((g) => g.char === 'B')?.state).toBe('empty');
  });

  it('adds glyphs from text and presets, and removes glyphs', () => {
    expect(ctx.api.addGlyphs('ł U+2190-U+2191 A')).toEqual([0x142, 0x2190, 0x2191]);
    expect(ctx.api.addCharset('polish')).toHaveLength(17); // ł already added
    expect(ctx.api.addCharset('polish')).toEqual([]);
    expect(() => ctx.api.addGlyphs('U+0000-U+FFFF')).toThrow(/larger than/);
    expect(() => ctx.api.addCharset('klingon' as never)).toThrow(/Unknown character set/);

    ctx.api.removeGlyph('ł');
    expect(ctx.api.getGlyph('ł')).toBeNull();
    expect(() => ctx.api.removeGlyph('ł')).toThrow(/not in the font/);
    expect(() => ctx.api.removeGlyph(' ')).toThrow(/cannot be removed/);
  });

  it('changes metrics and metadata, rejecting unknown keys', () => {
    ctx.api.setMetrics({ letterSpacing: 2, mode: 'monospace' });
    expect(ctx.api.getFont().metrics).toMatchObject({ letterSpacing: 2, mode: 'monospace' });
    ctx.api.setMetrics({ cellHeight: 10 }, { anchor: 'top' });
    expect(ctx.api.getFont().metrics.cellHeight).toBe(10);
    expect(ctx.api.getGlyph('A')?.pixels).toHaveLength(10);
    expect(() => ctx.api.setMetrics({ baseline: 99 })).toThrow(PixioApiError);
    expect(() => ctx.api.setMetrics({ size: 3 } as never)).toThrow(/Unknown metric "size"/);

    ctx.api.setMeta({ familyName: 'Tiny', designer: 'Me' });
    expect(ctx.api.getFont().meta).toMatchObject({ familyName: 'Tiny', designer: 'Me' });
    expect(() => ctx.api.setMeta({ author: 'x' } as never)).toThrow(/Unknown metadata field/);
  });

  it('round-trips the project through getFont/loadFont', () => {
    ctx.api.setGlyph('A', { pixels: rows(3, 12, '#') });
    const json = ctx.api.getFont();
    const other = setup();
    other.api.loadFont(json);
    expect(other.api.getFont()).toEqual(json);
    expect(() => other.api.loadFont({ format: 'nope' } as never)).toThrow(PixioApiError);
  });

  it('creates a new font with suggested metrics and chosen charsets', () => {
    ctx.api.newFont({ cellHeight: 16, familyName: 'Big', charsets: ['polish'] });
    const json = ctx.api.getFont();
    expect(json.meta.familyName).toBe('Big');
    expect(json.metrics.cellHeight).toBe(16);
    expect(json.glyphs).toHaveLength(19); // space + 18 Polish letters
    expect(() => ctx.api.newFont({ colour: 'red' } as never)).toThrow(/Unknown option/);
  });

  it('selects glyphs in the editor', () => {
    ctx.api.selectGlyph('Q');
    expect(ctx.editor.glyph).toBe(0x51);
    expect(() => ctx.api.selectGlyph('ł')).toThrow(/not in the font/);
  });

  it('reports validation issues with messages', () => {
    ctx.api.setMeta({ familyName: '' });
    const issues = ctx.api.validate();
    expect(issues[0]).toMatchObject({ level: 'error', code: 'missingFamilyName' });
    expect(issues.find((i) => i.code === 'emptyGlyph')).toMatchObject({
      glyph: '!',
      message: expect.any(String),
    });
  });

  it('refuses changes while another tab is editing', () => {
    ctx.host.active = false;
    expect(() => ctx.api.setGlyph('A', { pixels: rows(3) })).toThrow(/another tab/);
    expect(() => ctx.api.undo()).toThrow(/another tab/);
    expect(ctx.api.getGlyph('A')).not.toBeNull(); // reads still work
  });

  it('refuses changes during a drawing gesture', () => {
    ctx.store.begin('stroke');
    expect(() => ctx.api.setMeta({ designer: 'x' })).toThrow(/gesture/);
    ctx.store.cancel();
  });

  it('exports TTF, WOFF and WOFF2 and refuses on validation errors', async () => {
    const bytes = await ctx.api.exportFont('ttf');
    expect(new DataView(bytes.buffer).getUint32(0)).toBe(0x00010000);
    const woff = await ctx.api.exportFont('woff');
    expect(String.fromCharCode(...woff.subarray(0, 4))).toBe('wOFF');
    const woff2 = await ctx.api.exportFont('woff2');
    expect(String.fromCharCode(...woff2.subarray(0, 4))).toBe('wOF2');
    await expect(ctx.api.exportFont('otf' as never)).rejects.toThrow(/Unknown format/);
    ctx.api.setMeta({ familyName: '' });
    await expect(ctx.api.exportFont('ttf')).rejects.toThrow(/family name/);
  });

  it('tests the font through the host', async () => {
    await expect(ctx.api.testFont('Hi')).rejects.toThrow(/not available/);
    const host = {
      ...ctx.host,
      testFont: async (bytes: Uint8Array, text: string) => ({
        ok: bytes.length > 0 && text === 'Hi',
      }),
    };
    expect(await createPixioApi(host).testFont('Hi')).toEqual({ ok: true });
  });

  it('sets the preview text through the host, even in an inactive tab', () => {
    expect(() => ctx.api.setPreviewText('Hi')).toThrow(/not available/);
    let text = 'old';
    const host = {
      ...ctx.host,
      active: false,
      preview: { getText: () => text, setText: (value: string) => void (text = value) },
    };
    const api = createPixioApi(host);
    api.setPreviewText('Zażółć\ngęślą');
    expect(api.getPreviewText()).toBe('Zażółć\ngęślą');
    expect(() => api.setPreviewText(42 as never)).toThrow(PixioApiError);
  });

  it('reports that rendering needs a browser', async () => {
    await expect(ctx.api.renderText('Hi')).rejects.toThrow(/not available/);
  });
});

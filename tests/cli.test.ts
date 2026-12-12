import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXIT, run } from '../cli/pixio';
import { bitmapFromRows } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph, setMeta } from '../src/core/font';
import { serializeProject } from '../src/storage/projectFile';

let dir: string;
let project: string;

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pixio-cli-'));
  const base = createFont({ meta: { familyName: 'Cli Test' }, codepoints: [0x41, 0x42] });
  const rows = Array.from({ length: 12 }, (_, y) => (y > 2 && y < 9 ? '#...#' : '.....'));
  const font = setGlyph(base, { ...getGlyph(base, 0x41)!, bitmap: bitmapFromRows(rows) });
  project = join(dir, 'test.pixio');
  await writeFile(project, serializeProject(font));
  await writeFile(join(dir, 'broken.pixio'), '{ nope');
  await writeFile(join(dir, 'nameless.pixio'), serializeProject(setMeta(font, { familyName: '' })));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('pixio CLI', () => {
  it('prints help and the version', async () => {
    const help = capture();
    expect(await run(['--help'], help.io)).toBe(EXIT.ok);
    expect(help.out.join('\n')).toContain('pixio build <file.pixio>');
    const version = capture();
    expect(await run(['-v'], version.io)).toBe(EXIT.ok);
    expect(version.out[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('rejects bad usage with exit code 2', async () => {
    for (const args of [
      [],
      ['fly', project],
      ['build'],
      ['info', project, 'extra'],
      ['build', project, '--bogus'],
    ]) {
      const c = capture();
      expect(await run(args, c.io), args.join(' ')).toBe(EXIT.usage);
      expect(c.err.join('\n')).not.toBe('');
    }
    const missing = capture();
    expect(await run(['info', join(dir, 'missing.pixio')], missing.io)).toBe(EXIT.usage);
    expect(missing.err[0]).toContain('ENOENT');
    const broken = capture();
    expect(await run(['info', join(dir, 'broken.pixio')], broken.io)).toBe(EXIT.usage);
    expect(broken.err[0]).toContain('not a valid Pixio project');
  });

  it('builds all formats next to the project by default', async () => {
    const c = capture();
    expect(await run(['build', project], c.io)).toBe(EXIT.ok);
    const files = (await readdir(dir)).filter((f) => f.startsWith('CliTest-Regular.')).sort();
    expect(files).toEqual(['CliTest-Regular.ttf', 'CliTest-Regular.woff', 'CliTest-Regular.woff2']);
    expect(c.out).toHaveLength(3);
    expect(c.err.join('\n')).toMatch(/warning: \d+ empty glyphs?: B/);
    const woff2 = await readFile(join(dir, 'CliTest-Regular.woff2'));
    expect(woff2.subarray(0, 4).toString('latin1')).toBe('wOF2');
  });

  it('builds chosen formats into --out, reproducibly with SOURCE_DATE_EPOCH', async () => {
    const out = join(dir, 'out', 'nested');
    process.env.SOURCE_DATE_EPOCH = '1767225600';
    try {
      expect(await run(['build', project, '--ttf', '-o', out], capture().io)).toBe(EXIT.ok);
      const first = await readFile(join(out, 'CliTest-Regular.ttf'));
      expect(await run(['build', project, '--ttf', '-o', out], capture().io)).toBe(EXIT.ok);
      expect(await readFile(join(out, 'CliTest-Regular.ttf'))).toEqual(first);
      expect(await readdir(out)).toEqual(['CliTest-Regular.ttf']);
    } finally {
      delete process.env.SOURCE_DATE_EPOCH;
    }
  });

  it('refuses to build a font with errors', async () => {
    const c = capture();
    expect(await run(['build', join(dir, 'nameless.pixio')], c.io)).toBe(EXIT.invalid);
    expect(c.err.join('\n')).toContain('no family name');
  });

  it('validates with text and JSON output', async () => {
    const ok = capture();
    expect(await run(['validate', project], ok.io)).toBe(EXIT.ok);
    expect(ok.out.at(-1)).toMatch(/test\.pixio: 0 errors, 1 warning$/);

    const bad = capture();
    expect(await run(['validate', join(dir, 'nameless.pixio'), '--json'], bad.io)).toBe(
      EXIT.invalid,
    );
    const report = JSON.parse(bad.out.join('\n'));
    expect(report.errors).toBe(1);
    expect(report.issues[0]).toMatchObject({ level: 'error', code: 'missingFamilyName' });
    expect(report.issues.find((i: any) => i.code === 'emptyGlyph')).toMatchObject({
      glyph: 'B',
      codepoint: 0x42,
    });
  });

  it('prints project info', async () => {
    const text = capture();
    expect(await run(['info', project], text.io)).toBe(EXIT.ok);
    expect(text.out.join('\n')).toMatch(/Family\s+Cli Test/);
    expect(text.out.join('\n')).toMatch(/Glyphs\s+3 \(1 drawn, 2 empty\)/);

    const json = capture();
    expect(await run(['info', project, '--json'], json.io)).toBe(EXIT.ok);
    const data = JSON.parse(json.out.join('\n'));
    expect(data).toMatchObject({
      postScriptName: 'CliTest-Regular',
      unitsPerEm: 12 * 128,
      glyphs: { total: 3, drawn: 1, empty: 2 },
      range: ['U+0020', 'U+0042'],
    });
    expect(data.coverage['basic-latin']).toEqual({ present: 3, total: 95 });
  });
});

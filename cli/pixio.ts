import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { version } from '../package.json';
import { CHARSETS, type CharsetId } from '../src/core/charsets';
import { type Font, formatCodepoint, sortedGlyphs } from '../src/core/font';
import { isEmpty } from '../src/core/bitmap';
import { ISSUE_MESSAGES, type Issue, validateFont } from '../src/core/validate';
import { FONT_FORMATS, type FontFormat, buildFontFiles } from '../src/export';
import { postScriptName } from '../src/export/ttf';
import { ProjectFileError, parseProject } from '../src/storage/projectFile';

export const VERSION = version;

/** Where output goes; injectable for tests. */
export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const defaultIo: Io = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
};

/** Exit codes: 0 success, 1 invalid font or failed build, 2 usage or file error. */
export const EXIT = { ok: 0, invalid: 1, usage: 2 } as const;

const USAGE = `Pixio CLI ${VERSION}: build pixel fonts from .pixio projects.

Usage:
  pixio build <file.pixio> [--ttf] [--woff] [--woff2] [--out <dir>]
  pixio validate <file.pixio> [--json]
  pixio info <file.pixio> [--json]

build      Writes the font files (all three formats unless some are chosen),
           next to the project or into --out. Fails on validation errors.
validate   Prints errors and warnings; exits with 1 when there are errors.
info       Prints metadata, metrics, glyph counts and character set coverage.

Options:
  --out, -o <dir>  Output folder for build.
  --json           Machine-readable output for validate and info.
  --help, -h       Show this help.
  --version, -v    Show the version.

SOURCE_DATE_EPOCH (seconds) fixes the font's timestamps for reproducible builds.`;

class UsageError extends Error {}

async function loadProject(path: string): Promise<Font> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new UsageError(
      `Cannot read ${path}: ${(error as NodeJS.ErrnoException).code ?? String(error)}`,
    );
  }
  return parseProject(text);
}

function describeIssue(issue: Issue): string {
  const where =
    issue.glyph === undefined
      ? ''
      : ` ${String.fromCodePoint(issue.glyph)} ${formatCodepoint(issue.glyph)}:`;
  return `${issue.level}:${where} ${ISSUE_MESSAGES[issue.code]}`;
}

function issueJson(issue: Issue) {
  return {
    level: issue.level,
    code: issue.code,
    message: ISSUE_MESSAGES[issue.code],
    ...(issue.glyph !== undefined && {
      glyph: String.fromCodePoint(issue.glyph),
      codepoint: issue.glyph,
    }),
  };
}

/** Folds long runs of empty-glyph warnings into one line for terminal output. */
function printIssues(issues: Issue[], io: Io): void {
  const empty = issues.filter((i) => i.code === 'emptyGlyph');
  for (const issue of issues) if (issue.code !== 'emptyGlyph') io.err(describeIssue(issue));
  if (empty.length > 0) {
    const chars = empty.map((i) => String.fromCodePoint(i.glyph!)).join(' ');
    io.err(`warning: ${empty.length} empty glyph${empty.length === 1 ? '' : 's'}: ${chars}`);
  }
}

function sourceDate(): Date | undefined {
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (!epoch) return undefined;
  const seconds = Number(epoch);
  if (!Number.isInteger(seconds) || seconds < 0)
    throw new UsageError(`Invalid SOURCE_DATE_EPOCH "${epoch}"`);
  return new Date(seconds * 1000);
}

const formatSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

// --- Commands -------------------------------------------------------------------

async function build(file: string, values: Record<string, unknown>, io: Io): Promise<number> {
  const font = await loadProject(file);
  const issues = validateFont(font);
  printIssues(issues, io);
  if (issues.some((i) => i.level === 'error')) {
    io.err('Build stopped: fix the errors above.');
    return EXIT.invalid;
  }
  const chosen = FONT_FORMATS.filter((f) => values[f] === true);
  const formats: FontFormat[] = chosen.length > 0 ? chosen : [...FONT_FORMATS];
  const outDir = resolve(typeof values.out === 'string' ? values.out : dirname(resolve(file)));
  await mkdir(outDir, { recursive: true });
  const files = await buildFontFiles(font, formats, sourceDate());
  for (const f of files) {
    const path = join(outDir, f.fileName);
    await writeFile(path, f.bytes);
    io.out(`${path}  ${formatSize(f.bytes.length)}`);
  }
  return EXIT.ok;
}

async function validate(file: string, values: Record<string, unknown>, io: Io): Promise<number> {
  const font = await loadProject(file);
  const issues = validateFont(font);
  const errors = issues.filter((i) => i.level === 'error').length;
  if (values.json) {
    io.out(
      JSON.stringify(
        {
          file: basename(file),
          errors,
          warnings: issues.length - errors,
          issues: issues.map(issueJson),
        },
        null,
        2,
      ),
    );
  } else {
    printIssues(issues, io);
    io.out(
      `${basename(file)}: ${errors} error${errors === 1 ? '' : 's'}, ${issues.length - errors} warning${issues.length - errors === 1 ? '' : 's'}`,
    );
  }
  return errors > 0 ? EXIT.invalid : EXIT.ok;
}

/** Facts about a project, shared by text and JSON output. */
export function projectInfo(font: Font) {
  const glyphs = sortedGlyphs(font);
  const drawn = glyphs.filter((g) => !isEmpty(g.bitmap)).length;
  const coverage = Object.fromEntries(
    (Object.keys(CHARSETS) as CharsetId[]).map((id) => {
      const set = CHARSETS[id];
      return [id, { present: set.filter((cp) => font.glyphs.has(cp)).length, total: set.length }];
    }),
  );
  return {
    meta: font.meta,
    metrics: font.metrics,
    postScriptName: postScriptName(font.meta),
    unitsPerEm: font.metrics.cellHeight * 128,
    glyphs: { total: glyphs.length, drawn, empty: glyphs.length - drawn },
    range: glyphs.length
      ? [
          formatCodepoint(glyphs[0]!.codepoint),
          formatCodepoint(glyphs[glyphs.length - 1]!.codepoint),
        ]
      : [],
    coverage,
  };
}

async function info(file: string, values: Record<string, unknown>, io: Io): Promise<number> {
  const data = projectInfo(await loadProject(file));
  if (values.json) {
    io.out(JSON.stringify(data, null, 2));
    return EXIT.ok;
  }
  const { meta, metrics } = data;
  const rows: [string, string][] = [
    ['Family', meta.familyName],
    ['Style', meta.styleName],
    ['Version', meta.version],
    ['Designer', meta.designer || '—'],
    ['License', meta.license || '—'],
    ['PostScript name', data.postScriptName],
    ['Mode', metrics.mode],
    ['Cell height', `${metrics.cellHeight} px (unitsPerEm ${data.unitsPerEm})`],
    ['Baseline', `${metrics.baseline} rows below`],
    ['x-height', `${metrics.xHeight} px`],
    ['Cap height', `${metrics.capHeight} px`],
    metrics.mode === 'monospace'
      ? ['Cell width', `${metrics.monoAdvance} px`]
      : ['Letter spacing', `${metrics.letterSpacing} px`],
    ['Glyphs', `${data.glyphs.total} (${data.glyphs.drawn} drawn, ${data.glyphs.empty} empty)`],
    ['Range', data.range.join(' – ') || '—'],
    ...Object.entries(data.coverage).map(([id, c]): [string, string] => [
      `Coverage ${id}`,
      `${c.present}/${c.total}`,
    ]),
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  for (const [label, value] of rows) io.out(`${label.padEnd(width)}  ${value}`);
  return EXIT.ok;
}

const COMMANDS = { build, validate, info } as const;

/** Runs the CLI with the given arguments (without `node` and the script). */
export async function run(argv: readonly string[], io: Io = defaultIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        ttf: { type: 'boolean' },
        woff: { type: 'boolean' },
        woff2: { type: 'boolean' },
        out: { type: 'string', short: 'o' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return EXIT.usage;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    io.out(VERSION);
    return EXIT.ok;
  }
  const [command, file, ...rest] = positionals;
  if (values.help || !command) {
    (values.help ? io.out : io.err)(USAGE);
    return values.help ? EXIT.ok : EXIT.usage;
  }
  if (!(command in COMMANDS)) {
    io.err(`Unknown command "${command}".\n\n${USAGE}`);
    return EXIT.usage;
  }
  if (!file || rest.length > 0) {
    io.err(`"${command}" takes exactly one .pixio file.\n\n${USAGE}`);
    return EXIT.usage;
  }
  try {
    return await COMMANDS[command as keyof typeof COMMANDS](file, values, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(error.message);
      return EXIT.usage;
    }
    if (error instanceof ProjectFileError) {
      io.err(`${file}: not a valid Pixio project (${error.message})`);
      return EXIT.usage;
    }
    io.err(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.invalid;
  }
}

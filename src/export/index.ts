import type { Font } from '../core/font';
import { buildTtf, postScriptName } from './ttf';
import { buildWoff } from './woff';
import { buildWoff2 } from './woff2';

export type FontFormat = 'ttf' | 'woff' | 'woff2';
export const FONT_FORMATS: readonly FontFormat[] = ['woff2', 'woff', 'ttf'];

export const FORMAT_INFO: Record<
  FontFormat,
  { extension: string; mime: string; css: string; label: string }
> = {
  ttf: { extension: 'ttf', mime: 'font/ttf', css: 'truetype', label: 'TTF' },
  woff: { extension: 'woff', mime: 'font/woff', css: 'woff', label: 'WOFF' },
  woff2: { extension: 'woff2', mime: 'font/woff2', css: 'woff2', label: 'WOFF2' },
};

export interface FontFile {
  format: FontFormat;
  fileName: string;
  bytes: Uint8Array;
}

/** Converts a built TTF to the given format. */
export async function convertTtf(ttf: Uint8Array, format: FontFormat): Promise<Uint8Array> {
  if (format === 'ttf') return ttf;
  if (format === 'woff') return buildWoff(ttf);
  return buildWoff2(ttf);
}

/** Builds the requested formats from one TTF, in FONT_FORMATS order. */
export async function buildFontFiles(
  font: Font,
  formats: Iterable<FontFormat>,
  date?: Date,
): Promise<FontFile[]> {
  const wanted = new Set(formats);
  const ttf = buildTtf(font, date ? { date } : {});
  const base = postScriptName(font.meta);
  const list = FONT_FORMATS.filter((f) => wanted.has(f));
  return Promise.all(
    list.map(async (format) => ({
      format,
      fileName: `${base}.${FORMAT_INFO[format].extension}`,
      bytes: await convertTtf(ttf, format),
    })),
  );
}

/** Quotes a family name for CSS. */
function cssString(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** The `@font-face` rule and a usage example for the exported files. */
export function cssSnippet(
  font: Font,
  files: readonly Pick<FontFile, 'format' | 'fileName'>[],
): string {
  const family = cssString(font.meta.familyName.trim() || 'Untitled');
  const style = font.meta.styleName.toLowerCase();
  const weight = /\bbold\b/.test(style) ? 700 : 400;
  const italic = /\b(italic|oblique)\b/.test(style) ? 'italic' : 'normal';
  const size = font.metrics.cellHeight;
  const sources = files.map((f) => `url('${f.fileName}') format('${FORMAT_INFO[f.format].css}')`);
  return [
    '@font-face {',
    `  font-family: ${family};`,
    `  src: ${sources.join(',\n       ')};`,
    `  font-weight: ${weight};`,
    `  font-style: ${italic};`,
    '  font-display: swap;',
    '}',
    '',
    '.pixel-text {',
    `  font-family: ${family}, monospace;`,
    `  font-size: ${size}px; /* crisp at ${size}px, ${size * 2}px, ${size * 3}px… */`,
    `  line-height: ${size}px;`,
    '  font-synthesis: none;',
    '  -webkit-font-smoothing: none; /* macOS */',
    '}',
  ].join('\n');
}

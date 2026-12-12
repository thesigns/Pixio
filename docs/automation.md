# Pixio automation API and CLI

Pixio exposes `window.pixio` so that scripts and AI agents (for example Claude Code driving a browser) can draw and inspect a font. Every change goes through the same document store as the UI: it is one undo step, it is autosaved, and the editor shows it immediately.

Open the browser console on the Pixio page and run `pixio.help()` for a short overview.

## Conventions

- **Glyph references** (`GlyphRef`): a single character (`'a'`, `'ł'`), a code (`'U+0142'`, case-insensitive) or a codepoint number (`0x142`).
- **Pixels** are row strings, top row first: `'.'` is off, `'#'` is on. A glyph has exactly `cellHeight` rows, all of the same length (its width). A zero-width glyph is `pixels: []`.
- **Coordinates:** row `cellHeight - baseline - 1` is the lowest row standing on the baseline. Rows below it are the descent.
- **Errors:** invalid input throws a `PixioApiError` with a descriptive message. A call either applies completely or not at all.
- **Tabs:** only one Pixio tab edits at a time. In an inactive tab, reads work but changes throw.
- **Version:** `pixio.apiVersion` follows semver.

## Reference

### Project

| Call                             | Description                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getFont(): PixioFileJson`       | The whole project, in the same shape as a `.pixio` file.                                                                                                                                                                              |
| `loadFont(json)`                 | Replaces the project with a `.pixio` object (one undo step).                                                                                                                                                                          |
| `newFont(options?)`              | Starts a new project, like _File → New_ (clears history and the file name). Options: any metric or metadata field, plus `charsets` (default `['basic-latin']`). Setting only `cellHeight` suggests baseline, x-height and cap height. |
| `setMetrics(patch, { anchor? })` | Changes metrics. A new `cellHeight` adds or removes rows at the `'top'` (default) or `'bottom'` of every glyph.                                                                                                                       |
| `setMeta(patch)`                 | Changes metadata: `familyName`, `styleName`, `version`, `designer`, `copyright`, `license`, `licenseUrl`.                                                                                                                             |

Metrics: `cellHeight` (1–128), `baseline` (rows below the baseline), `xHeight`, `capHeight` (rows above the baseline), `mode` (`'proportional'` or `'monospace'`), `letterSpacing` (proportional, −32–64), `monoAdvance` (monospace cell width, 1–255).

### Glyphs

| Call                                                      | Description                                                                                                           |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `listGlyphs()`                                            | `{ char, codepoint, width, state: 'empty' \| 'drawn' }[]`, sorted by codepoint.                                       |
| `getGlyph(ref)`                                           | `{ char, codepoint, width, leftBearing, advanceAdjust, pixels, advance }` or `null`.                                  |
| `setGlyph(ref, { pixels, leftBearing?, advanceAdjust? })` | Sets a glyph, creating it if missing. Omitted spacing keeps the current values (or 0).                                |
| `setGlyphs({ [ref]: input })`                             | Sets many glyphs in one undo step. All or nothing.                                                                    |
| `removeGlyph(ref)`                                        | Removes a glyph. The space (U+0020) cannot be removed.                                                                |
| `addGlyphs(text)`                                         | Adds empty glyphs from characters, codes and ranges, e.g. `'ł → U+2190-U+2193'`. Returns the added codepoints.        |
| `addCharset(id)`                                          | Adds the missing glyphs of `'basic-latin'`, `'latin-1'`, `'polish'` or `'latin-ext-a'`. Returns the added codepoints. |

Spacing: in proportional mode the advance is `leftBearing + width + advanceAdjust + letterSpacing`. In monospace mode it is always `monoAdvance`, and glyphs should fit inside it.

### Editor

| Call                   | Description                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `selectGlyph(ref)`     | Opens a glyph in the editor.                                                                                                           |
| `undo()` / `redo()`    | Returns `false` when there was nothing to undo or redo.                                                                                |
| `setPreviewText(text)` | Puts text (newlines allowed) into the preview panel, as if typed, so the person sees it set in the font. Works in an inactive tab too. |
| `getPreviewText()`     | The preview panel's current text.                                                                                                      |

### Feedback

| Call                                          | Description                                                                                                                  |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `renderText(text, { scale?, showAdvances? })` | PNG data URL of the text set in the font, black on white. Missing characters are red boxes. `scale` 1–16, default 4.         |
| `renderGlyphSheet({ scale?, columns? })`      | PNG data URL of every glyph in a labelled grid, with the advance box and the baseline.                                       |
| `validate()`                                  | `{ level, code, message, glyph? }[]`: `missingFamilyName` (error), `noDrawnGlyphs`, `emptyGlyph`, `monoOverflow` (warnings). |

### Export

| Call                 | Description                                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exportFont(format)` | The font as `'ttf'`, `'woff'` or `'woff2'` bytes (`Uint8Array`). Fails when `validate()` reports errors. The first WOFF2 call loads the encoder (~1 MB). |
| `testFont(text?)`    | Loads the built TTF in the browser (Chrome checks it with its OTS sanitizer) and reports `{ ok, error? }`.                                               |

To save the bytes from a script, wrap them in a `Blob` (`type: 'font/ttf'`, `'font/woff'` or `'font/woff2'`) and download it.

## Example

```js
pixio.newFont({ familyName: 'Tiny', cellHeight: 8, charsets: ['basic-latin'] });
pixio.getFont().metrics; // { cellHeight: 8, baseline: 2, xHeight: 4, capHeight: 5, ... }

pixio.setGlyphs({
  H: {
    pixels: ['.....', '#...#', '#...#', '#####', '#...#', '#...#', '.....', '.....'],
  },
  i: { pixels: ['.', '#', '.', '#', '#', '#', '.', '.'] },
});

const png = await pixio.renderText('Hi Hi', { scale: 6, showAdvances: true });
```

## Suggested agent workflow

1. Read `getFont().metrics` to learn the cell height, baseline and guides.
2. Draw a few reference glyphs (e.g. `H`, `o`, `n`, `p`) with `setGlyphs` and check them with `renderGlyphSheet`.
3. Draw the rest of the character set in batches, keeping stem widths, x-height and spacing consistent with the references.
4. Inspect `renderText` output for words that stress spacing (`minimum`, `HOLIDAY`, `0123456789`) and fix glyphs or `leftBearing` / `advanceAdjust`.
5. Show the result to the person with `setPreviewText('…')`: it appears in the preview panel, set in the font.
6. Run `validate()` and resolve what it reports.
7. Call `testFont()` and, if it is `ok`, `exportFont('woff2')` (or `'ttf'`, `'woff'`).

To show text to a human, prefer `setPreviewText`. An image returned by `renderText` can be saved by decoding the base64 part of the data URL.

## Command-line interface

The `pixio` CLI builds and checks `.pixio` projects without a browser, e.g. in CI or from an agent's shell. It uses the same model, validation and export code as the editor.

```sh
npm run build:cli                     # once: bundles dist-cli/pixio.mjs
npx pixio build MyFont.pixio          # WOFF2, WOFF and TTF next to the project
npx pixio build MyFont.pixio --woff2 --out dist/fonts
npx pixio validate MyFont.pixio       # exit code 1 when there are errors
npx pixio info MyFont.pixio --json
```

| Command                                                 | Description                                                                                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `build <file> [--ttf] [--woff] [--woff2] [--out <dir>]` | Writes the chosen formats (all three by default) as `<PostScriptName>.<ext>`. Prints warnings to stderr and stops on errors. |
| `validate <file> [--json]`                              | Prints errors and warnings, or a JSON report `{ file, errors, warnings, issues }`.                                           |
| `info <file> [--json]`                                  | Metadata, metrics, PostScript name, glyph counts, codepoint range and coverage of each character set preset.                 |

**Exit codes:** `0` success; `1` validation errors or a failed build; `2` bad usage, an unreadable file or an invalid project.

**Reproducible builds:** set `SOURCE_DATE_EPOCH` (seconds since 1970) to fix the timestamps in the font, so identical projects give identical files.

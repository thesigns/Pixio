# Pixio — Specification

Pixio is a browser-based editor for 1-bit pixel fonts. It exports TrueType (TTF), WOFF and WOFF2 fonts.

- **Status:** draft, awaiting approval
- **License:** MIT, © Jakub W. Adamczyk
- **Language of all files and code:** English

---

## 1. Goals and non-goals

### 1.1 Goals (v1)

- Design pixel fonts of any cell height (1–128 px), monospace or proportional.
- 1-bit glyphs: every pixel is either on or off.
- A fast, keyboard-friendly editor whose feel is inspired by Aseprite.
- Export valid, crisp fonts as TTF, WOFF and WOFF2 that pass Chrome's OTS sanitizer.
- Fully client-side: no backend, no accounts, and projects never leave the user's machine.
- Public, deployable as a static site.

### 1.2 Non-goals (v1), possible later

- Kerning (pair adjustments, `GPOS` / `kern`).
- Composite glyphs (e.g. `ą` = `a` + ogonek).
- Import from PNG sprite sheets, BDF or existing TTF files.
- Multiple styles per project (one font per project).
- Non-square pixels.
- Color, ligatures, vertical layout, TrueType hinting instructions, embedded bitmap strikes (`EBDT`/`EBLC`).
- WebMCP integration (see §9.3).

---

## 2. Platform and tech stack

| Area            | Choice                                                         |
| --------------- | -------------------------------------------------------------- |
| Language        | TypeScript (`strict`)                                          |
| Build           | Vite                                                           |
| UI              | Plain TypeScript + DOM, no framework                           |
| Rendering       | HTML Canvas 2D                                                 |
| Tests           | Vitest                                                         |
| Lint / format   | ESLint + Prettier                                              |
| Target browsers | Latest Chrome / Edge (primary); Firefox and Safari best effort |
| Hosting         | Any static host (GitHub Pages, Netlify, Cloudflare Pages)      |
| CLI runtime     | Node.js ≥ 20 (for the optional `pixio` CLI, §9.2)              |

**Architecture rule:** `core/`, `export/` and `storage/projectFile.ts` must be DOM-free (no `window`, `document` or Canvas). This lets the same code run in the browser, in Vitest and in the Node CLI. Browser-only concerns live in `editor/`, `ui/`, `storage/autosave.ts` and `automation/`.

**Runtime dependencies are kept minimal:**

- A WebAssembly build of Google's `woff2` encoder (e.g. `wawoff2`) for WOFF2 export. It is loaded lazily via dynamic `import()` on first WOFF2 export. Its license is to be verified at implementation time.

**Dev-only dependencies:**

- `opentype.js`, used in tests only, to parse and verify exported fonts.

**Browser APIs used:**

- Canvas 2D
- IndexedDB
- `CompressionStream('deflate')` for WOFF1
- `FontFace` for the live font test
- File System Access API (`showSaveFilePicker` / `showOpenFilePicker`) where available, falling back to `<a download>` / `<input type="file">`

---

## 3. Data model

### 3.1 Coordinates

- The glyph bitmap is indexed `(x, y)`, where `x` is the column (0 = left) and `y` is the row (0 = top).
- Every glyph bitmap has exactly `cellHeight` rows.
- `baseline` is the number of pixel rows below the baseline, i.e. the descent in pixels.
- Ascent in pixels is `cellHeight − baseline`.

### 3.2 Font

```ts
interface Font {
  schemaVersion: 1;
  meta: FontMeta;
  metrics: FontMetrics;
  glyphs: Glyph[]; // sorted by codepoint, unique codepoints
}

interface FontMeta {
  familyName: string; // e.g. "Pixio Sans"
  styleName: string; // default "Regular"
  version: string; // "1.000"
  designer: string;
  copyright: string;
  license: string; // preset: "SIL Open Font License 1.1"
  licenseUrl: string; // preset: "https://openfontlicense.org"
}

interface FontMetrics {
  cellHeight: number; // 1..128 px
  baseline: number; // 0..cellHeight-1, rows below baseline (= descent)
  xHeight: number; // px above baseline (guide + OS/2 sxHeight)
  capHeight: number; // px above baseline (guide + OS/2 sCapHeight)
  mode: 'proportional' | 'monospace';
  letterSpacing: number; // proportional: px added after each glyph (default 1)
  monoAdvance: number; // monospace: fixed advance width in px
}
```

### 3.3 Glyph

```ts
interface Glyph {
  codepoint: number; // Unicode scalar value
  leftBearing: number; // px, may be negative (e.g. "j" tucking under the previous glyph)
  advanceAdjust: number; // proportional only: extra px added to the advance (may be negative)
  bitmap: Bitmap; // width (0..255) × cellHeight
}

interface Bitmap {
  width: number;
  height: number;
  data: Uint8Array; // width * height, 0 = off, 1 = on, row-major
}
```

In the formulas below, `width` means `bitmap.width`.

**Immutability:** fonts, glyphs and bitmaps are immutable values. Every edit returns a new `Font` that shares all unchanged glyphs with the previous one. This makes undo snapshots cheap and rules out accidental shared-state bugs.

**Advance width:**

- Proportional: `advance = leftBearing + width + letterSpacing + advanceAdjust` (clamped to ≥ 0).
- Monospace: `advance = monoAdvance` for every glyph. `advanceAdjust` is ignored.

**Constraints:**

- `leftBearing ≥ −128`.
- `leftBearing + width ≤ 255`.
- Glyphs never extend above or below the cell vertically.

**Monospace warnings (no data is ever clipped automatically):**

- A glyph with `leftBearing < 0` or `leftBearing + width > monoAdvance` is flagged with an overflow warning.

**Mode switching:**

- Proportional → monospace sets `monoAdvance` to the most common proportional advance (as one undo step); the _Cell width_ field then shows it for adjustment.
- Glyphs keep their pixels and widths. Overflowing glyphs are flagged.
- Monospace → proportional keeps everything. Advances become computed again.

**Glyph states, as shown in the glyph grid:**

- **missing:** the codepoint is not in the project.
- **empty:** in the project, no pixels on.
- **drawn:** has pixels.

Only glyphs that are in the project are exported. Empty glyphs other than whitespace trigger an export warning.

### 3.4 Defaults for a new project

| Setting         | Default                                         |
| --------------- | ----------------------------------------------- |
| `cellHeight`    | 12                                              |
| `baseline`      | 3                                               |
| `capHeight`     | 7                                               |
| `xHeight`       | 5                                               |
| `mode`          | proportional                                    |
| `letterSpacing` | 1                                               |
| `monoAdvance`   | 6                                               |
| Character set   | Basic Latin (U+0020–U+007E)                     |
| New glyph width | 5 (proportional), `monoAdvance − 1` (monospace) |
| Space (U+0020)  | always present; width 3, no pixels              |

All values are editable in the _New project_ dialog (changing the cell height there re-suggests baseline, x-height and cap height: about ¼ of the height below the baseline, cap height leaving ~15% above it, x-height ≈ 72% of the cap height) and later in the _Font_ panel.

**Changing `cellHeight` on an existing project:**

- Rows are added or removed at the top (above the ascent) or at the bottom (below the descent), as the user chooses.
- The _Change cell height_ dialog (from the Font panel or Font menu) shows the resulting baseline and warns when glyphs have pixels in rows that would be removed, before applying. It is one undo step.

---

## 4. Character sets

**Presets that can be added in bulk:**

- Basic Latin (U+0020–U+007E)
- Latin-1 Supplement (U+00A0–U+00FF)
- Polish: `ĄĆĘŁŃÓŚŹŻąćęłńóśźż`
- Latin Extended-A (U+0100–U+017F)

**Adding individual glyphs:**

- Type the character itself, e.g. `ł`.
- Or type a code, e.g. `U+0142`.
- Or type a range, e.g. `U+2190-U+2193`.

**Removing glyphs:**

- _Glyph → Remove glyph_ (or `−` in the glyph panel header) removes the current glyph; it is undoable, so there is no confirmation. Removing several at once is a possible later addition.
- U+0020 cannot be removed.

**Add glyphs dialog** (`+` in the glyph panel header, or _Glyph → Add glyphs…_):

- A text field for characters, codes and ranges (above), plus checkboxes for the presets, each showing how many of its glyphs are missing.
- A live count of new glyphs, or the parse error (invalid character or code, invalid range, range larger than 4096).
- Adding is one undo step; the first new glyph (lowest codepoint) is selected.
- A _Unicode character map…_ button opens the character map (below) in its place.

**Unicode character map** (_Glyph → Unicode character map…_ (`Ctrl+U`), or the button in the _Add glyphs_ dialog):

A large modal dialog for browsing all of Unicode 17.0 block by block and adding characters from it. Three columns: block list, character grid, details; below them the selection count and the buttons.

- **Block list:** every block of Unicode 17.0, grouped by plane (0 Basic Multilingual, 1 Supplementary Multilingual, 2 Supplementary Ideographic, 3 Tertiary Ideographic, 14 Supplementary Special-purpose, 15–16 Supplementary Private Use). Each row shows the block name, its range and its coverage as `in font/assigned` (e.g. `12/128`); fully covered blocks get a check mark. A filter field above the list matches block names (case-insensitive substring). Typing a single character or a code (`U+0142`, `0142`) instead jumps to its block and focuses its cell; other text of two or more characters also searches character names (below).
- **Character grid:** the selected block in rows of 16, each row headed by its code (`U+004x`), as in the official code charts. A cell shows the character in the system fonts. Characters already in the font get an accent border; unassigned codepoints, surrogates and noncharacters are dimmed and cannot be selected; controls, format characters and whitespace show `·` (space shows `␣`), as in the glyph grid, and combining marks are shown on a dotted circle (`◌́`). A _Show my glyphs_ toggle draws the font's own pixel thumbnails in the cells of characters it contains. Only the visible rows are in the DOM, so the largest blocks (CJK, ~20,000 cells) scroll smoothly.
- **Details:** the hovered or focused character, large, with its code, its block, its general category (Letter, Mark, Number, Punctuation, Symbol, Separator, Other) whether it is in the font, missing or unassigned, and its name (below). A cell's tooltip shows its code and name.
- **Selecting:** click toggles a character; `Shift`+click selects the range from the last clicked cell within the block; arrow keys move the focus and `Space` toggles. The selection is kept across blocks while the dialog is open. Characters already in the font cannot be selected. The footer shows `Selected: {count}` and _Clear selection_.
- **Adding:** _Add selected_ (or `Enter`) adds the selected characters, and _Add missing from block_ adds every assigned character of the block that is not in the font yet. Either is one undo step, selects the first new glyph and closes the dialog. Like the _Add glyphs_ dialog, one addition is limited to 4,096 glyphs; above that the button is disabled, with the limit in its tooltip (_Add missing from block_) or next to the selection count (_Add selected_).
- **Going to a glyph:** double-clicking a character that is in the font closes the dialog and selects that glyph.
- A click outside the dialog does not close it (the selection would be lost); _Cancel_ and `Escape` do.
- The dialog opens at the block it was last showing in this session, otherwise at the block of the current glyph. Nothing is persisted.
- **Data:** block ranges and names, plus the assigned codepoints with their general category as compact ranges, are generated from the Unicode 17.0 data files (`Blocks.txt`, `DerivedGeneralCategory.txt`) by `scripts/unicode-data.mjs` into `src/core/unicodeData.ts`. The generated file is committed; the script runs only when moving to a new Unicode version. It does not depend on the browser's or Node's own Unicode version, so the map and the tests behave the same everywhere. The data is a separate chunk, loaded when the dialog first opens.
- **Character names:** the official names (e.g. LATIN SMALL LETTER L WITH STROKE), English only. Controls, whose name in `UnicodeData.txt` is `<control>`, show their control alias from `NameAliases.txt` (e.g. NULL, LINE FEED). Names that follow from the codepoint are derived, not stored: CJK unified ideographs and Tangut ideographs (`CJK UNIFIED IDEOGRAPH-4E00`), Hangul syllables (the Unicode algorithm, e.g. HANGUL SYLLABLE GA), and the ranges whose names end in their own code (Egyptian hieroglyphs, Khitan small script, Nüshu, CJK compatibility ideographs). Private use characters, surrogates and unassigned codepoints have no name.
- **Name data:** generated by the same script into `src/core/unicodeNames.ts` (about 0.9 MB, about 140 KB compressed), a chunk of its own, loaded in the background when the dialog opens; until it arrives, names are simply blank.
- **Name search:** text in the filter field that is not a character or a code, two or more characters long, also searches names. Every word of the query must be the start of a word of the name (words are separated by spaces and hyphens), in any order, case-insensitively; a single letter or digit must be a whole word, as it would otherwise match LATIN, LETTER… everywhere (`l stroke` finds Ł and ł, `arrow left` finds LEFTWARDS ARROW). Derived names are not searched, since they would flood the results; those characters are found by code. While there are matches, a _Search results ({count})_ entry heads the block list and the grid shows the matching characters in codepoint order, in rows of 16 without row codes; clicking a block shows that block, clicking the entry shows the results again. Selecting and adding work as in a block, with _Add missing from results_ in place of _Add missing from block_. At most 2,000 results are shown; above that a hint asks to refine the search.

**Glyph grid** (left panel):

- Header: glyph count, `+` (add) and `−` (remove current).
- Each cell shows a crisp thumbnail (integer-scaled to ~32 px tall), the character (`␣` for space) and the codepoint on hover. Empty glyphs have a dimmed label; in monospace mode, glyphs overflowing the cell get a warning border.
- The current glyph is highlighted and scrolled into view.
- Search box (`Ctrl+F`): matches typed characters (a single letter case-insensitively, e.g. `a` finds `a` and `A`) or a hex code prefix with or without `U+` (e.g. `U+01`, `0142`). `Enter` opens the first match, `Escape` clears the search.
- Thumbnails are redrawn only for glyphs that changed.

---

## 5. Editor

### 5.1 Layout

```
┌──────────┬────────────────────────────┬────────────┐
│ Glyphs   │                            │ Glyph      │
│ grid     │      Main canvas           │ properties │
│          │                            │ Font       │
│          │                            │ settings   │
├──────────┴────────────────────────────┴────────────┤
│ Preview                                             │
└─────────────────────────────────────────────────────┘
```

- **Top bar:** the app name followed by a desktop-style menu bar with drop-down menus (see below).
- **Toolbar:** tools, placed vertically next to the canvas.
- **Theme:** dark, with a pixel-art feel and crisp 1 px UI lines. Light theme is out of scope for v1.

**Menu bar:**

| Menu  | Items (shortcut)                                                                                                                                                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File  | New… (`Alt+Shift+N`), Open… (`Ctrl+O`), Save (`Ctrl+S`), Save as… (`Ctrl+Shift+S`), Export… (`Ctrl+Shift+E`)                                                                                                                                      |
| Edit  | Undo (`Ctrl+Z`), Redo (`Ctrl+Y`), Cut, Copy, Paste, Delete, Select all (`Ctrl+A`), Deselect (`Ctrl+D`)                                                                                                                                            |
| Glyph | Previous / next glyph (`,` / `.`), Flip horizontal (`Shift+H`), Flip vertical (`Shift+V`), Invert (`Ctrl+I`), Clear, Trim width to content, Add / remove column on the left / right, Add glyphs…, Unicode character map… (`Ctrl+U`), Remove glyph |
| Font  | Font settings…, Validate                                                                                                                                                                                                                          |
| Tools | Pencil, Eraser, Line, Rectangle, Filled rectangle, Fill, Selection (shortcuts as in §5.3)                                                                                                                                                         |
| View  | Zoom in / out / fit, toggles for pixel grid, guides, glyph context and reference glyph, Use current glyph as reference, Character preview, Preview font (sans-serif / serif / monospace), UI language                                             |
| Help  | Keyboard shortcuts, Automation API, About Pixio                                                                                                                                                                                                   |

**Behavior:**

- Click a title to open its menu; while a menu is open, hovering another title switches to it. Clicking outside or pressing `Escape` closes it.
- Full keyboard support: arrows move between menus and items, `Enter`/`Space` activates, `Home`/`End` jump.
- Each item shows its shortcut on the right. Toggles and the language choice show a check mark. Items that cannot run right now are shown disabled.
- Menu items, shortcuts and the Automation API all invoke the same **commands** (one registry of id, label, shortcut, run, enabled and checked state). Behavior lives in one place.
- A command may have extra, unlisted shortcuts (e.g. `Ctrl+Shift+Z` for Redo).
- While typing in a text field, only commands marked _global_ (Open, Save, Save as, Export) react to shortcuts. Everything else is left to the field (e.g. `Ctrl+Z` undoes typing).
- Shortcuts do nothing while a modal dialog is open.
- `Escape` cancels a dialog. Dialogs with input (New project, Add glyphs, Unicode character map, Font settings, Cell height, Export) stay open on a click outside them, so a stray click does not lose what was entered; dialogs that only show information (Help, Validate) and confirmations close on it.
- Shift is ignored for symbol and digit keys (`+`, `#`, `,`), since keyboard layouts differ on which of them need Shift.

**Shortcut rules:**

- No `Ctrl+Alt` combinations: on Polish and many other keyboard layouts `Ctrl+Alt` is `AltGr` and types characters such as `ń`.
- No browser-reserved combinations that a page cannot intercept (`Ctrl+N`, `Ctrl+T`, `Ctrl+W`, `Ctrl+Tab`). This is why New uses `Alt+Shift+N`.

### 5.2 Canvas

**Rendering:**

- The edited glyph is drawn at an integer zoom (2×–64×).
- A pixel grid is drawn from 6× zoom up and can be toggled with `#`.

**Guides (each toggleable):**

- Baseline, x-height, cap height.
- Ascent (cell top) and descent (cell bottom).
- Glyph origin (x = 0), bitmap right edge, advance width.

**Glyph context:**

- Context glyphs are drawn to the left and right of the edited glyph, all equally dimmed, each at the pen position the advances before it give, to judge spacing. _View → Glyph context_ toggles them (on by default).
- The glyph panel's _Context_ section chooses where they come from:
  - _Codepoint order_ (default): the font's previous and next glyphs, 1, 2 or 3 on each side (default 1), or _To the edge_: as many as fit in the visible part of the canvas. The order does not wrap around.
  - _Custom text_: one line of up to 100 characters (default `HH HH`) in which a space stands for the edited glyph: a space glyph has nothing to look at, so every visible character, `?` included, stays free for the context. The text before the first space is drawn to the left and the rest to the right; any further spaces show the edited glyph again. Text without a space is used on both sides (`nn` gives `nn▢nn`, ▢ being the edited glyph). Characters the font lacks are drawn as the `.notdef` box, as in the preview; tabs and line breaks are dropped. Text saved by earlier versions, which marked the edited glyph with `?`, is converted when it has `?` and no space.
- The context settings are kept in the editor state.

**Reference glyph (onion skin):**

- _View → Use current glyph as reference_, or typing a character into the glyph panel's reference field, picks the glyph; it is then drawn semi-transparent (accent color) over every other glyph being edited, at its own bearing relative to the origin, so the glyph's pixels never hide it.
- The _Reference glyph_ toggle shows or hides it. Opacity is stored in the editor state (default 35%); a slider comes with the properties panel.

**Character preview:**

- A fixed 160 px box in the top-right corner of the canvas shows the current character set in a system font, large and smooth (as text, not pixels), as a model while drawing. Below the character: its code and a font switch.
- The font switch cycles through sans-serif (the UI font), serif and monospace; _View → Preview font_ offers the same choice. The box is toggled with _View → Character preview_ (on by default). Both are kept in the editor state.
- The box never takes clicks meant for the canvas: pointer events pass through it, except on the font switch. While the pointer is over its area, it turns almost transparent, so the pixels under it stay visible.
- Combining marks are shown on a dotted circle (`◌́`); space shows `␣` and other whitespace `·`, as in the glyph grid.

**Zoom and pan:**

- Mouse wheel zooms around the cursor, one zoom level per notch (levels 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64).
- `+` (or `=`) / `-` zoom in and out around the view center.
- `Space`+drag or the middle mouse button pans.
- `0` fits the glyph to view. The first view of a session is fitted automatically.
- Edges are snapped to whole device pixels, so the grid stays crisp at fractional display scaling (e.g. 125%).

**Overlay:** the bottom-left corner shows the glyph character and codepoint, its size, the hovered pixel coordinates and the selection size.

**Editor state** (current glyph, tool, view toggles, the preview font and the context settings, zoom and pan) is kept in `localStorage` and restored on reload. Selection and clipboard are not.

### 5.3 Tools (Aseprite-style shortcuts)

| Tool      | Key | Behavior                                                                                                                               |
| --------- | --- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Pencil    | `B` | Left = draw, right = erase. `Shift`+click draws a line from the last point.                                                            |
| Eraser    | `E` | Left = erase.                                                                                                                          |
| Line      | `L` | Left = draw, right = erase. `Shift` snaps to 0°/45°/90°.                                                                               |
| Rectangle | `U` | Outline. `Shift+U` = filled. Right button erases.                                                                                      |
| Fill      | `G` | 4-connected flood fill. Right button fills with off.                                                                                   |
| Selection | `M` | Drag to select, drag inside to move, click outside to deselect. Arrow keys move the selection by 1 px; `Escape` or `Ctrl+D` deselects. |

**Selection details:**

- The selection is clipped to the glyph bitmap when created.
- Moving or transforming it _lifts_ its pixels into a floating layer drawn over the rest (off-pixels are transparent). Pixels the floating layer passes over are kept, not destroyed. Each move, arrow press or transform is one undo step.
- With a selection, Flip, Invert and Clear act on the selection only; `Del` / `Backspace` clears it.
- Copy (`Ctrl+C`) copies the selection, or the whole glyph (pixels, width and spacing) when nothing is selected. Paste puts a region back as a floating selection at its original position and switches to the selection tool; a whole glyph replaces the current one.
- The clipboard is internal to Pixio.
- Any other edit, undo/redo, switching glyphs or switching to another tool drops the selection (its pixels stay where they are).

### 5.4 Glyph operations

- Shift the whole glyph content 1 px: `Shift+Arrow` (wraps off by default).
- Flip horizontal / vertical; clear; invert.
- Copy / paste a whole glyph between glyphs: `Ctrl+C` / `Ctrl+V` with no selection.

**Width editing:**

- Numeric input, or drag the handle on the bitmap's right edge on the canvas (one undo step per drag).
- Add or remove a column on the left or right. Adding on the left shifts the content right.
- Trim empty columns: auto-fit width to content and adjust `leftBearing` accordingly.

**Bearing and advance:**

- Numeric inputs in the properties panel.

### 5.4a Side panels

**Glyph panel** (right, top): the character and codepoint; _Width_, _Left bearing_, _Advance adjust_ (disabled in monospace) as number inputs, each change one undo step and clamped to the limits; the resulting _Advance_; the monospace overflow warning. Below, the _Reference glyph_: a one-character field to type or paste it into (emptying the field clears it; a character missing from the font is flagged and sets no reference), its codepoint, a _Show_ toggle and an opacity slider. Then the _Context_ (§5.2): the source (_Codepoint order_ / _Custom text_), and the number of glyphs per side (1, 2, 3, _To the edge_) or the text field.

**Font panel** (right, bottom): family name, mode, letter spacing (proportional) or cell width (monospace), cell height with a _Change…_ button, baseline (rows below), x-height and cap height (clamped to the ascent; lowering the ascent clamps them too), and a _Font settings…_ button.

**Validate** (_Font → Validate_): lists errors and warnings; empty glyphs are collapsed into one line of clickable characters, and clicking a glyph opens it.

**Help menu:** _Keyboard shortcuts_ (`F1`, generated from the command registry plus canvas gestures), _Automation API_ (a short intro pointing to `docs/automation.md`) and _About_.

**Font settings dialog:** all metadata fields (family, style, version, designer, copyright, license, license URL), applied together as one undo step.

**New project dialog** (_File → New…_, `Alt+Shift+N`): family name, vertical metrics, mode and spacing, and which presets to include (Basic Latin checked). When the current project has unsaved changes, the dialog says so and its _Create_ button is styled as destructive; there is no separate confirmation. The new project starts clean, without a file name.

Invalid values are never stored: inputs are clamped, and anything the model still rejects is reported in a notification while the field reverts.

### 5.5 Navigation

- `,` / `.` go to the previous / next glyph, as with frames in Aseprite.
- Click a glyph in the grid to open it.
- `Ctrl+F` focuses the glyph search.

### 5.6 Undo / redo

- `Ctrl+Z`, and `Ctrl+Y` or `Ctrl+Shift+Z`.
- One global history covers pixel edits, glyph operations, metrics, metadata and glyph add/remove.
- Each entry stores the font snapshot before and after the change (cheap thanks to immutability, §3.3), a short command id, and the glyph it was made in, so undo/redo can bring that glyph into view.
- One stroke (mouse down → up) is one undo step. Multi-step changes run as a _transaction_: intermediate updates are shown live but only the final state is recorded. Cancelling a transaction restores the state before it.
- The limit is 500 steps.
- History is not persisted across reloads.

**Unsaved changes (“dirty”):** the document is dirty when it differs from the snapshot last saved to or opened from a file. Undoing back to that snapshot makes it clean again. The top bar shows the project name with a `●` marker when dirty, and the browser tab title mirrors it.

---

## 6. Preview

- A multiline text input; the default is `The quick brown fox jumps over the lazy dog.` / `Zażółć gęślą jaźń 0123456789` on two lines. Tabs count as four spaces. No wrapping (the preview scrolls).
- Scales: 1×, 2×, 3×, 4×, 8×. The text, scale and the advance-box toggle are remembered in `localStorage`.
- **Model render (default):** drawn on a canvas directly from the model, snapped to device pixels, and updated on every edit including strokes in progress. Missing characters render as the `.notdef` box (a hollow rectangle from the baseline to the cap height, half the cell height wide) in a distinct color.
- Occurrences of the current glyph are highlighted. Clicking a character opens its glyph; hovering shows the character and its code.
- **Font test:** builds the TTF in memory, loads it via `FontFace` and renders the text as real HTML/CSS text at `cellHeight × scale` px. This shows exactly what users of the exported font will see. It is rebuilt automatically 300 ms after each committed change (not mid-stroke); the status line shows the file size or the load error. Chosen with a _Model / Font test_ selector next to the scale.
- Optional: show the advance boxes (alternating shades).

---

## 7. Persistence

### 7.1 Autosave

- The working project is autosaved to IndexedDB, debounced by about 500 ms after each change. Mid-stroke updates are not written; the committed stroke is.
- Pending changes are also written immediately when the tab is hidden or closed.
- The record holds the project in `.pixio` format (so restoring uses the same parser and migrations as opening a file), the dirty flag and the file name.
- It is restored on load, including the dirty state. A corrupt record is ignored with a console warning.
- v1 keeps one working project. _New project_ and _Open_ ask for confirmation if there are unsaved changes, i.e. changes not saved to a file.

**One editing tab at a time:**

- Only the tab holding the `pixio-session` Web Lock edits and autosaves. A tab opened while another holds it shows a modal overlay (“Pixio is open in another tab”) with _Use this tab_; shortcuts are inactive behind it.
- _Use this tab_ asks the active tab over a `BroadcastChannel` to flush its autosave and release the lock, then loads the latest autosave and becomes active; the other tab shows the overlay. If the active tab does not answer within 2 s (e.g. frozen), the lock is stolen.
- Browsers without Web Locks treat every tab as active.

**Saving to a file:**

- Where the File System Access API exists (Chrome, Edge), _Save_ writes back to the file that was opened or last saved, without asking. _Save as_ always asks. The file handle is kept in memory only, so after a reload the first _Save_ asks for a location again.
- Elsewhere, _Open_ uses a file input and _Save_ downloads the file.
- The suggested name is the current file name, or the family name plus `.pixio`.
- A file that fails to parse is not opened. A notification explains why, e.g. invalid JSON, not a Pixio file, a newer schema version, or damaged data with the exact field.

### 7.2 Project file

- Extension: `.pixio` (UTF-8 JSON).
- `pixels` are stored as an array of row strings using `.` for off and `#` for on. This keeps files human-readable and diff-friendly.

```json
{
  "format": "pixio",
  "schemaVersion": 1,
  "meta": {
    "familyName": "Pixio Sans",
    "styleName": "Regular",
    "version": "1.000",
    "designer": "",
    "copyright": "",
    "license": "SIL Open Font License 1.1",
    "licenseUrl": "https://openfontlicense.org"
  },
  "metrics": {
    "cellHeight": 12,
    "baseline": 3,
    "xHeight": 5,
    "capHeight": 7,
    "mode": "proportional",
    "letterSpacing": 1,
    "monoAdvance": 6
  },
  "glyphs": [
    {
      "codepoint": 65,
      "width": 5,
      "leftBearing": 0,
      "advanceAdjust": 0,
      "pixels": [
        ".....",
        ".....",
        ".###.",
        "#...#",
        "#...#",
        "#####",
        "#...#",
        "#...#",
        "#...#",
        ".....",
        ".....",
        "....."
      ]
    }
  ]
}
```

- `schemaVersion` enables future migrations.
- Invalid files are rejected with a clear error message.

---

## 8. Export

### 8.1 General

**Export dialog:**

- _File → Export…_ (`Ctrl+Shift+E`, also from text fields).
- Checkboxes for the formats: WOFF2, WOFF, TTF, each with its file name and a one-line hint. The choice is remembered (default WOFF2 + TTF).
- The file name is based on the PostScript name, e.g. `PixioSans-Regular.woff2`.
- Validation issues are listed before writing (same list as _Font → Validate_, glyph links included). Errors disable _Export_; warnings do not.
- **Saving:** one format → a save-file picker; several → a folder picker (all files written into it). Without the File System Access API the files are downloaded. The picker is shown before building, because it needs the click's user activation.

**After export, the dialog shows:**

- The written files with their sizes.
- An `@font-face` CSS snippet (sources in WOFF2 → WOFF → TTF order, weight and style from the style name, `font-display: swap`) plus an example class with `font-size: <cellHeight>px`, a matching `line-height`, `font-synthesis: none` and `-webkit-font-smoothing: none`, with a _Copy CSS_ button.
- A note that the font is pixel-perfect at `font-size: <cellHeight>px` and at its integer multiples.

### 8.2 Units

- `unitsPerPixel = 128` (fixed).
- `unitsPerEm = cellHeight × 128`, i.e. 128–16384, within the valid range.

This makes `1em = cellHeight px`, which is what makes the font crisp at integer sizes.

**Pixel `(x, y)` of a glyph covers, in font units (y up, origin at the baseline):**

- `xMin = (leftBearing + x) × 128`, `xMax = xMin + 128`
- `yMin = (cellHeight − baseline − 1 − y) × 128`, `yMax = yMin + 128`

The maximum coordinate is `255 × 128 = 32640`, which fits in int16.

### 8.3 Bitmap → outline

**Algorithm:**

1. For every on-pixel, emit its 4 boundary edges oriented so that the filled area is on the right, which gives clockwise outer contours as TrueType expects.
2. Cancel edge pairs that are shared by two on-pixels (opposite directions).
3. Link the remaining edges into closed loops.
   - At ambiguous vertices (two diagonal pixels touching at a corner), always take the right turn. Diagonally touching pixels then become separate contours that share a point. Rendering is unaffected, and there is no self-intersection.
4. Merge collinear points, so that only corner points remain.
5. Holes come out naturally as counter-clockwise inner contours.

**Result:** non-overlapping contours of on-curve points only, with straight segments. No overlapping squares, so there are no anti-aliasing seams, and the files are small.

**Verification (unit tests):** rasterizing the produced contours (even-odd and non-zero) must reproduce the source bitmap exactly. This is checked on hand-made cases (holes, checkerboards, single pixels, full cells) and on randomized bitmaps.

### 8.4 TTF writer (custom)

The writer is custom-built. `opentype.js` writes CFF-flavored OTF, not `glyf`-based TrueType.

**Glyph order:**

- 0: `.notdef`, auto-generated as a hollow rectangle from the baseline to the cap height, `max(1, round(cellHeight/2))` px wide.
- Then all project glyphs sorted by codepoint.

**Tables:**

| Table           | Notes                                                                                                                                                                                                                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `head`          | `unitsPerEm`; `indexToLocFormat = 1` (long); font bounding box; created/modified timestamps; `fontRevision` from `version`; `lowestRecPPEM = cellHeight`; `checkSumAdjustment`.                                                                                                                                            |
| `hhea`          | `ascender = (cellHeight − baseline) × 128`, `descender = −baseline × 128`, `lineGap = 0`; `advanceWidthMax`, `minLeftSideBearing`, etc. computed.                                                                                                                                                                          |
| `maxp`          | Version 1.0; `maxPoints`, `maxContours`, …; `maxZones = 1`; zero instruction-related values.                                                                                                                                                                                                                               |
| `OS/2`          | Version 4. Typo ascender/descender equal to the `hhea` values; `sTypoLineGap = 0`; `usWinAscent` / `usWinDescent` covering the cell; `fsSelection` with `USE_TYPO_METRICS` and `REGULAR`; `sxHeight`, `sCapHeight`; `xAvgCharWidth`; Unicode range bits; `fsType = 0` (installable). For monospace: PANOSE proportion = 9. |
| `hmtx`          | Advance width and `lsb = xMin` per glyph.                                                                                                                                                                                                                                                                                  |
| `cmap`          | Format 4 for BMP codepoints, (0,3) and (3,1). Plus format 12, (0,4) and (3,10), if any codepoint > U+FFFF. U+00A0 maps to the space glyph if not defined separately.                                                                                                                                                       |
| `loca` / `glyf` | Simple glyphs, on-curve points only, no instructions. Empty glyphs have zero-length entries.                                                                                                                                                                                                                               |
| `name`          | Windows platform (3,1,0x409), UTF-16BE. IDs: 0 copyright, 1 family, 2 subfamily, 3 unique ID, 4 full name, 5 `Version x.yyy`, 6 PostScript name (sanitized to `[A-Za-z0-9-]`, max 63 chars), 9 designer, 13 license, 14 license URL.                                                                                       |
| `post`          | Format 3 (no glyph names); `isFixedPitch = 1` in monospace mode.                                                                                                                                                                                                                                                           |

**File structure:**

- Tables sorted by tag, 4-byte aligned, with correct checksums.
- `checkSumAdjustment` is computed over the whole file.

**Implementation notes (milestone 6):**

- `src/export/outline.ts` traces bitmaps as in §8.3; `src/export/ttf.ts` writes the tables; `src/export/binary.ts` holds the big-endian writer and checksums.
- `head.flags = 0x000B` (baseline at y=0, lsb = xMin, integer ppem). Output is deterministic for a given date.
- Glyph flags are run-length encoded; coordinates use the short forms where possible.
- Advances are clamped to 511 px (65408 units, the uint16 limit).
- Styles: `Bold` / `Italic` in the style name set `macStyle`, `fsSelection` and `usWeightClass`. Non-standard styles (anything but Regular, Bold, Italic, Bold Italic) write `Family Style` / `Regular` as names 1/2 plus typographic names 16/17.
- OS/2: vendor `NONE`; Unicode range bits for the blocks Pixio's presets and common symbols touch; code page bits 1252, 1250, 1251, 1253 by coverage; strikeout one pixel thick through the middle of the x-height; `post` underline one pixel, one row below the baseline row.
- The PostScript name strips diacritics (`Łódź` → `Lodz`).

### 8.5 WOFF (1.0)

- Each table is compressed with `CompressionStream('deflate')`, which produces zlib, as WOFF requires.
- A table is stored uncompressed if compression does not make it smaller.
- Every table is padded to 4 bytes; `majorVersion` / `minorVersion` come from `head.fontRevision`. No metadata or private blocks.

### 8.6 WOFF2

- The TTF from §8.4 is passed to the lazily loaded Google `woff2` encoder (WebAssembly).
- This gives the standard `glyf`/`loca` transform and Brotli compression.
- The encoder is the `wawoff2` package (MIT), ~930 kB with the WebAssembly inlined, loaded on first use as a separate chunk.
- Its Emscripten binding exports its module only under Node, so in the browser Pixio imports the binding's source (`?raw`) and evaluates it with its own `Module` object (`new Function`), waiting for `onRuntimeInitialized`. Under Node (tests, CLI) the package is imported normally. A future Content Security Policy must therefore allow `unsafe-eval`, or the binding must be rebuilt as an ES module.

### 8.7 Export verification

**Unit tests:**

- Parse the exported TTF with `opentype.js`.
- Assert that metrics, `cmap`, advances and contours match the model.

**Browser check:**

- The _Font test_ preview (§6) loads the font through Chrome's OTS sanitizer. Load failures are reported in the UI.

**Optional local / CI check:**

- `ots-sanitize` and/or fontTools `ttx`, when available on the machine. Not required to build.

---

## 9. Automation

Pixio is designed so that scripts and AI agents (e.g. Claude Code with browser tools) can design fonts programmatically. The `.pixio` row-string format (§7.2) is already agent-friendly. The interfaces below add a feedback loop (draw → render → inspect → refine) and headless builds.

### 9.1 Automation API (`window.pixio`)

The page exposes a documented, versioned API object on `window.pixio`.

**Design rules:**

- Every mutating call goes through the same command layer as the UI. Changes made through the API are undoable, autosaved and immediately visible in the editor.
- Glyphs are addressed by a character (`'a'`) or a codepoint (`0x61`).
- Pixel data is exchanged as row strings (`'.'` = off, `'#'` = on), the same as in the project file.
- Calls validate their input and throw descriptive errors. Calls never partially apply: a multi-glyph call is one undo step, applied completely or not at all.
- `pixio.apiVersion` follows semver. Breaking changes bump the major version.

```ts
interface PixioApi {
  apiVersion: string; // "1.0.0"

  // Project
  getFont(): PixioFileJson; // full project, same shape as .pixio
  loadFont(json: PixioFileJson): void; // replace the project (one undo step)
  newFont(options?: Partial<FontMetrics & FontMeta>): void;
  setMetrics(patch: Partial<FontMetrics>): void;
  setMeta(patch: Partial<FontMeta>): void;

  // Glyphs
  listGlyphs(): { char: string; codepoint: number; width: number; state: 'empty' | 'drawn' }[];
  getGlyph(ref: string | number): GlyphJson | null;
  setGlyph(
    ref: string | number,
    glyph: {
      pixels: string[]; // cellHeight rows, all of equal length = width
      leftBearing?: number;
      advanceAdjust?: number;
    },
  ): void; // creates the glyph if missing
  setGlyphs(glyphs: Record<string, GlyphInput>): void; // batch, one undo step
  removeGlyph(ref: string | number): void;
  addCharset(preset: 'basic-latin' | 'latin-1' | 'polish' | 'latin-ext-a'): void;

  // Editor
  selectGlyph(ref: string | number): void;
  undo(): void;
  redo(): void;
  setPreviewText(text: string): void; // the preview panel's sample text (API 1.3.0)
  getPreviewText(): string;

  // Feedback
  renderText(text: string, options?: { scale?: number; showAdvances?: boolean }): Promise<string>; // PNG data URL
  renderGlyphSheet(options?: { scale?: number; columns?: number }): Promise<string>; // PNG data URL of all glyphs
  validate(): { level: 'error' | 'warning'; code: string; message: string; glyph?: string }[];

  // Export
  exportFont(format: 'ttf' | 'woff' | 'woff2'): Promise<Uint8Array>;
  testFont(text: string): Promise<{ ok: boolean; error?: string }>; // load the built TTF via FontFace (OTS check)
}
```

**Implementation notes:**

- `exportFont` fails when validation reports errors; WOFF and WOFF2 arrived in API 1.2.0. `testFont(text)` builds the TTF, loads it with `FontFace` (Chrome runs OTS on it) and checks `document.fonts.check` for the text; the face is removed afterwards. Both arrived in API 1.1.0.
- `getGlyph` also returns `char` and the computed `advance`. `addGlyphs(text)` accepts the same input as the _Add glyphs_ dialog. `help()` returns a short overview for console discovery. `setMetrics` takes `{ anchor: 'top' | 'bottom' }` for `cellHeight` changes. `newFont` accepts `charsets` and suggests vertical metrics when only `cellHeight` is given; like _File → New_ it clears the history.
- Unknown keys in `setMetrics`, `setMeta` and `newFont` are rejected rather than ignored.
- Changes are refused (with an error) in an inactive tab (§7.1) and during a drawing gesture. `setPreviewText` is not a document change: it works in any tab and is not undoable; the text is remembered like text typed into the preview.
- `renderText` uses black on white with red `.notdef` boxes; `renderGlyphSheet` labels each cell with the character and code and shows the advance box and baseline.
- `window.pixio` is a frozen, non-writable property.

**Documentation:** `docs/automation.md` contains the API reference and an example agent workflow.

**Example workflow:**

1. Draw reference glyphs.
2. Batch-draw the rest of the character set with `setGlyphs`.
3. Call `renderText` / `renderGlyphSheet` and inspect the images.
4. Fix inconsistencies.
5. Call `validate`, then `exportFont`.

**Exposure:** the API is always available. It adds no network surface, because it only acts on the local page.

### 9.2 Command-line interface (`pixio` CLI)

A Node.js CLI reuses the DOM-free `core/`, `export/` and `storage/projectFile.ts` modules.

```
pixio build <file.pixio> [--ttf] [--woff] [--woff2] [--out <dir>]
pixio validate <file.pixio>          # prints warnings/errors, exit code 1 on errors
pixio info <file.pixio>              # metrics, glyph count, coverage
```

**Behavior:**

- Defaults: all three formats, output next to the input file. `--out` / `-o` creates the folder if needed.
- `build` prints warnings to stderr (empty glyphs folded into one line) and refuses to build when validation reports errors.
- `validate` and `info` accept `--json` for machine-readable output; messages are English (`ISSUE_MESSAGES` in `core/validate.ts`, shared with the API).
- Exit codes: `0` success, `1` validation errors or a failed build, `2` bad usage, unreadable file or invalid project.
- `SOURCE_DATE_EPOCH` fixes the `head` timestamps, for reproducible builds.
- WOFF uses Node's `CompressionStream`. WOFF2 uses the same WASM encoder as the browser, imported directly from the `wawoff2` package.

**Packaging and use:**

- `cli/pixio.ts` holds the commands and an exported `run(argv, io)` (used by the tests); `cli/main.ts` is the entry point.
- `npm run build:cli` bundles `dist-cli/pixio.mjs` with Vite in SSR mode (`vite.cli.config.ts`, Node 20 target). Dependencies stay external; the browser-only WOFF2 path is dropped via `import.meta.env.SSR`.
- `package.json` exposes it through `bin`, so `npx pixio` works inside the repository (and anywhere once the package is published to npm, which v1 does not do).
- Type-checked with `tsconfig.cli.json` (Node types), separately from the browser code.
- Allows agents and CI to build fonts from `.pixio` files without a browser.

### 9.3 WebMCP (future)

WebMCP is an experimental browser proposal that lets a page register tools directly for AI agents (e.g. `navigator.modelContext`). Once it stabilizes in Chrome, the §9.1 API can be registered as WebMCP tools with little extra work, since the API is already shaped as discrete, validated, JSON-in/JSON-out commands.

Not part of v1. This section is tracked only to keep the API design compatible with it.

---

## 10. Internationalization

- UI languages: English (default) and Polish.
- The initial language comes from `navigator.language`. It can be switched in _View → Language_ and the choice is persisted in `localStorage`; `<html lang>` follows it.
- Strings live in typed dictionaries (`en.ts`, `pl.ts`). A missing key is a TypeScript error; a test checks that both languages use the same `{parameters}`.
- Messages thrown by the model (`FontError`) and the automation API are English only; the UI clamps inputs, so they rarely reach users.

---

## 10a. Error handling and empty states

- Uncaught errors and unhandled promise rejections are shown in an error toast (at most one every 3 s) and logged.
- If the app cannot start, the page shows an error screen with the message and a _Reload_ button.
- Autosave: when browser storage is unavailable at startup, or a write fails, a toast tells the user to save to a file; a later successful write reports recovery. A corrupt autosave is skipped with a toast.
- Empty states: a first-run hint on the canvas (main tools, glyph navigation, `F1`) until any glyph has pixels; a hint in the preview when its text is empty; “no match” in the glyph search.

## 10b. Deployment

- `.github/workflows/ci.yml` runs format check, lint, typecheck, tests and build on pushes to `main` and on pull requests.
- `.github/workflows/deploy.yml` builds and publishes `dist/` to GitHub Pages on pushes to `main` (one-time setup: _Settings → Pages → Source: GitHub Actions_). The relative `base: './'` makes the build work under `/Pixio/`.

---

## 11. Project structure

```
pixio/
├─ index.html
├─ package.json
├─ tsconfig.json
├─ vite.config.ts
├─ LICENSE                 # MIT, Jakub W. Adamczyk
├─ README.md
├─ SPEC.md
├─ public/
├─ AGENTS.md               # guidance for AI coding agents
├─ src/
│  ├─ main.ts              # bootstrap
│  ├─ app.ts               # app controller: document store, tab lock, autosave, file open/save
│  ├─ core/                # DOM-free model and logic
│  │  ├─ font.ts           # Font / Glyph types, limits, defaults, immutable updates, invariants
│  │  ├─ bitmap.ts         # pixel ops: get/set, resize, shift, flip, flood fill, trim
│  │  ├─ glyphOps.ts       # glyph-level edits (columns, trim)
│  │  ├─ metrics.ts        # advances, mono overflow, suggested metrics
│  │  ├─ charsets.ts       # presets, codepoint parsing
│  │  ├─ unicode.ts        # Unicode blocks, planes, assigned codepoints, categories, coverage
│  │  ├─ unicodeData.ts    # generated from the Unicode 17.0 data files (lazy chunk)
│  │  ├─ unicodeNames.ts   # generated character names (lazy chunk of its own)
│  │  ├─ unicodeNameSearch.ts # name lookup (derived names) and name search
│  │  ├─ history.ts        # snapshot undo/redo
│  │  ├─ store.ts          # document store: apply, transactions, dirty state, change events
│  │  ├─ textLayout.ts     # text layout for the preview and rendering
│  │  ├─ notdef.ts         # .notdef box
│  │  └─ validate.ts       # export issues
│  ├─ editor/
│  │  ├─ editor.ts         # editor state: current glyph, tool, view options, selection
│  │  ├─ canvas.ts         # canvas element, pointer and wheel input
│  │  ├─ render.ts         # drawing: glyph, grid, guides, neighbors, onion skin, selection
│  │  ├─ viewport.ts       # zoom / pan
│  │  ├─ tools.ts          # pencil, eraser, line, rectangles, fill, selection
│  │  ├─ selection.ts      # floating selection, clipboard
│  │  └─ commands.ts       # editor commands (edit, glyph, tools, view)
│  ├─ ui/                  # DOM: shell, menubar, command registry, shortcuts, panels, preview, dialogs
│  ├─ export/
│  │  ├─ outline.ts        # bitmap → contours
│  │  ├─ binary.ts         # big-endian byte writer helpers
│  │  ├─ ttf.ts            # TTF writer
│  │  ├─ woff.ts           # WOFF 1.0
│  │  └─ woff2.ts          # lazy WASM WOFF2
│  ├─ storage/
│  │  ├─ autosave.ts       # IndexedDB
│  │  ├─ projectFile.ts    # .pixio serialize / parse / migrate
│  │  └─ tabLock.ts        # one editing tab (Web Locks + BroadcastChannel)
│  ├─ automation/
│  │  ├─ api.ts            # window.pixio (DOM-free)
│  │  └─ rasterizer.ts     # PNG rendering for the API (canvas)
│  ├─ i18n/                # en.ts, pl.ts, index.ts
│  └─ styles/
├─ cli/
│  ├─ pixio.ts             # Node CLI commands (build / validate / info), run()
│  └─ main.ts              # CLI entry point
├─ scripts/
│  └─ unicode-data.mjs     # regenerates src/core/unicodeData.ts and unicodeNames.ts from the Unicode data files
├─ docs/
│  └─ automation.md        # API + CLI reference, agent workflow example
└─ tests/                  # Vitest: bitmap, outline, ttf, projectFile, history, api, cli
```

---

## 12. Milestones

1. **Scaffold:** Vite + TS + Vitest + ESLint/Prettier, LICENSE, README, empty app shell.
2. **Core:** data model, bitmap ops, history, project file format, autosave, with tests.
3. **Canvas editor:** viewport, rendering, guides, all tools, shortcuts.
4. **Panels:** glyph grid, character sets, glyph properties, font settings, New project dialog, onion skin.
5. **Preview + Automation API:** model render; `window.pixio` (project, glyph, editor and feedback calls), with tests; `docs/automation.md`.
6. **TTF export:** outline tracer and TTF writer, with tests. Adds the _Font test_ preview and the API calls `exportFont('ttf')` / `testFont`.
7. **WOFF / WOFF2 export:** export dialog, warnings, CSS snippet.
8. **i18n + polish:** Polish translation, empty states, error handling, deploy config.
9. **CLI:** `pixio build | validate | info`, with tests and docs.
10. **Unicode character map:** generated Unicode 17.0 data with tests, the character map dialog (§4); then character names in the details and name search.

Each milestone ends in a working, runnable state.

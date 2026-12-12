# AGENTS.md

Guidance for AI coding agents working on Pixio, a browser-based editor for 1-bit pixel fonts with TTF/WOFF/WOFF2 export. Plain TypeScript and Vite, no UI framework, fully client-side.

`SPEC.md` is the source of truth for behavior and the roadmap (§12 lists the milestones). Read the relevant section before changing a feature, and update it in the same change when behavior changes.

## Commands

```sh
npm install
npm run dev          # Vite dev server on http://localhost:5173
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint (flat config, typescript-eslint)
npm test             # Vitest, run once (tests/**/*.test.ts, Node environment)
npm run format       # Prettier
npm run build        # typecheck + production build into dist/
npm run build:cli    # Node CLI into dist-cli/pixio.mjs (then: npx pixio --help)
```

Before you report a change as done, run `typecheck`, `lint`, `test` and `build`, plus `npx prettier --write` on the files you touched. The dev server is often already running: check port 5173 before starting another one.

## Layout

```
src/
  main.ts          bootstrap: App, Editor, command registration, shell, tab overlay, window.pixio
  app.ts           app controller: document store, tab lock, autosave, open/save, new project
  core/            DOM-free model and logic (also used by tests and the CLI)
    font.ts        Font/Glyph/metrics types, LIMITS, defaults, immutable updates, validation
    bitmap.ts      1-bit bitmap ops (Uint8Array, row strings '.'/'#')
    glyphOps.ts    glyph-level edits (columns, trim)
    metrics.ts     advances, mono overflow, suggested metrics
    store.ts       DocumentStore: apply / transactions / undo / redo / dirty
    history.ts     snapshot history
    charsets.ts    presets, codepoint parsing ("ł U+2190-U+2193")
    textLayout.ts  text layout for the preview and rendering
    notdef.ts      .notdef box
    validate.ts    export issues
  editor/          canvas editor: Editor state, viewport, tools, selection, rendering, commands
  ui/              DOM: shell, menubar, panels, dialogs, forms, preview, shortcuts, command registry
  storage/         .pixio file format, IndexedDB autosave, single-tab lock
  automation/      window.pixio API (api.ts is DOM-free; rasterizer.ts needs a canvas)
  i18n/            en.ts (source of keys), pl.ts, index.ts
  styles/main.css  the only stylesheet (dark theme, CSS variables)
cli/               Node CLI: pixio.ts (commands, run()), main.ts (entry); tsconfig.cli.json
tests/             Vitest unit tests (cli.test.ts is type-checked with the CLI config)
docs/automation.md public API reference: keep it in sync with src/automation/api.ts
```

## Architecture rules

- **Immutable model.** `Font`, `Glyph` and `Bitmap` are never mutated: create new objects and share unchanged parts. Undo stores whole font snapshots, which is cheap only because of this.
- **All document changes go through `DocumentStore`.** Use `store.apply(label, fn, glyph?)` for one undo step, or `begin` / `update` / `commit` for gestures such as strokes (one stroke is one undo step). Pass the glyph codepoint so undo can jump to it. Never assign to the store's font directly.
- **`core/` stays DOM-free** so it runs in Node (tests, the CLI). The same goes for `storage/projectFile.ts` and `automation/api.ts`.
- **Commands.** Menus, shortcuts and toolbars all use the command registry (`ui/commands.ts`), with commands defined in `ui/appCommands.ts`, `ui/panelCommands.ts` and `editor/commands.ts`, and menus laid out in `ui/appMenus.ts`. Add a command there rather than wiring a handler to a button or key directly.
- **Shortcuts:**
  - Never use Ctrl+Alt (it is AltGr on Polish and other layouts).
  - Never use combinations the browser reserves (Ctrl+N/T/W/Tab). That is why New is Alt+Shift+N.
  - `tests/menus.test.ts` checks for duplicate shortcuts.
  - Only commands marked `global` fire while typing in a text field, and nothing fires while a modal dialog is open.
- **UI.**
  - Build DOM with `h()` from `ui/dom.ts`, forms with `ui/form.ts`, dialogs with `openDialog` / `confirmDialog` from `ui/dialog.ts`.
  - Panels receive a `disposers` array and must register their unsubscribe functions in it: the shell is rebuilt when the language changes.
- **Canvas rendering** snaps to device pixels: one font pixel is `round(zoom * devicePixelRatio)` device pixels. Keep pixel art crisp: no smoothing, integer scales.
- **Validation.** Invalid values never reach the model. Clamp inputs in the UI. Model functions throw `FontError`, and the UI reports it with `applySafely` (toast). The automation API rethrows it as `PixioApiError` with a descriptive message.
- **Single editing tab.** Only the tab holding the Web Lock (`storage/tabLock.ts`) edits and autosaves. API calls that change the document must refuse in an inactive tab.

## Conventions

- **Language:** all code, comments, docs and commit messages are in English. User-facing strings go through i18n: add every key to both `src/i18n/en.ts` and `src/i18n/pl.ts`. Avoid Polish plural forms by phrasing counts as `Label: {count}`.
- **TypeScript:** strict mode with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. Use `import type` for types. Do not use `any` in `src/`.
- **Style:** Prettier with single quotes, print width 100 and trailing commas. Files use LF line endings (`.gitattributes`). On Windows, scripts that write files must not produce CRLF.
- **Comments:** explain why something is done, not what the code does. Exported functions get a short doc comment when the name is not enough.
- **Tests:** cover `core/`, `storage/`, `automation/api.ts` and pure UI helpers. Vitest runs in Node; for IndexedDB use `fake-indexeddb`. Prefer real short delays over fake timers, which hang fake-indexeddb.
- **Dependencies:** keep runtime dependencies at zero unless the spec calls for one (e.g. the WOFF2 encoder). Ask before adding any.
- **Project file format** (`.pixio`, `storage/projectFile.ts`): any change needs a `schemaVersion` bump and a migration in `migrate()`, plus tests.
- **Automation API:** it is public and versioned (`API_VERSION`, semver). Additions are a minor bump and breaking changes a major one. Update `docs/automation.md` and SPEC §9.1 together with the code.

## Workflow

- Discuss non-trivial features first: the spec is agreed before implementation.
- Commit only when asked. Commit messages have an imperative summary line and a short bullet body.
- Verify UI changes in the browser (Chrome is the primary target) and check the console for errors. If you edit a user's project through the UI or API while testing, undo it afterwards.

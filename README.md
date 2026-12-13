# Pixio

Pixio is a browser-based editor for **1-bit pixel fonts**. Draw glyphs on a pixel grid, preview text live, and export real fonts as **TTF**, **WOFF** and **WOFF2**.

**Try it:** https://thesigns.github.io/Pixio/

Everything runs in your browser: there is no account, and your projects never leave your machine.

## Features

- Any cell height from 1 to 128 px; proportional or monospace fonts.
- Aseprite-style tools and shortcuts: pencil, eraser, line, rectangles, fill, selection with move, flip and copy/paste.
- Guides for the baseline, x-height and cap height; a reference glyph (onion skin); neighbouring glyphs for context.
- Character set presets (Basic Latin, Latin-1, Polish, Latin Extended-A) and any characters or ranges you type.
- A Unicode 17.0 character map: browse every block, see what the font covers and add characters from it.
- Live text preview, plus a _Font test_ mode that renders the exported font as real text.
- Export to WOFF2, WOFF and TTF with a ready-to-paste `@font-face` snippet. `1em` equals the cell height, so the font is pixel-perfect at `font-size: <cellHeight>px` and at its integer multiples.
- Projects are saved as `.pixio` files (readable JSON) and autosaved in the browser.
- An automation API (`window.pixio`) so scripts and AI agents can draw and inspect fonts, and a `pixio` CLI that builds fonts from `.pixio` files: see [docs/automation.md](docs/automation.md).
- UI in English and Polish.

Chrome and Edge are the primary targets. Other modern browsers work too; without the File System Access API, files are downloaded instead of saved in place.

## Development

Requires Node.js 20 or newer.

```sh
npm install
npm run dev        # start the dev server
npm test           # run unit tests
npm run lint       # lint
npm run typecheck  # type-check
npm run build      # production build into dist/
npm run build:cli  # CLI build into dist-cli/, then: npx pixio --help
```

The production build in `dist/` is a static site and can be served from any static host. Pushes to `main` are deployed to GitHub Pages by `.github/workflows/deploy.yml`.

[SPEC.md](SPEC.md) is the full specification and roadmap; [AGENTS.md](AGENTS.md) has guidance for AI coding agents.

## License

[MIT](LICENSE) © Jakub W. Adamczyk

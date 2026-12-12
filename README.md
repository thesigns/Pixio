# Pixio

Pixio is a browser-based editor for **1-bit pixel fonts**. Draw glyphs on a pixel grid, preview text live, and export real fonts as **TTF**, **WOFF** and **WOFF2**.

> **Status:** early development. See [SPEC.md](SPEC.md) for the full specification and roadmap.

## Features (planned for v1)

- Any cell height from 1 to 128 px; monospace or proportional fonts.
- Aseprite-style tools and shortcuts: pencil, eraser, line, rectangle, fill, selection.
- Guides for the baseline, x-height and cap height; a reference glyph (onion skin); neighbor glyph context.
- Live preview, plus a real-font test that loads the exported font in the browser.
- Crisp output: `1em` equals the cell height, so the font is pixel-perfect at `font-size: <cellHeight>px` and at its integer multiples.
- Fully client-side: no account, and your projects never leave your machine.
- Automation API (`window.pixio`) and a CLI, so scripts and AI agents can work with fonts too.
- UI in English and Polish.

## Development

Requires Node.js 20 or newer.

```sh
npm install
npm run dev        # start the dev server
npm test           # run unit tests
npm run lint       # lint
npm run typecheck  # type-check
npm run build      # production build into dist/
```

The production build in `dist/` is a static site and can be served from any static host.

## License

[MIT](LICENSE) © Jakub W. Adamczyk

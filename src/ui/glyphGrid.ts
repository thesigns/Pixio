import { type Bitmap, isEmpty } from '../core/bitmap';
import { type Glyph, formatCodepoint, sortedCodepoints } from '../core/font';
import { overflowsMonoCell } from '../core/metrics';
import { glyphLabel } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import { t } from '../i18n';
import { runCommand } from './commands';
import { h } from './dom';

/** Target thumbnail height in CSS pixels; the scale is the largest integer that fits. */
const THUMB_HEIGHT = 32;

interface Cell {
  element: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  glyph: Glyph | null;
  cellHeight: number;
}

/** Draws a bitmap 1:1 into a canvas; CSS scales it up with crisp pixels. */
export function drawThumbnail(canvas: HTMLCanvasElement, bitmap: Bitmap, scale: number): void {
  canvas.width = Math.max(1, bitmap.width);
  canvas.height = Math.max(1, bitmap.height);
  canvas.style.width = `${bitmap.width * scale}px`;
  canvas.style.height = `${bitmap.height * scale}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx || bitmap.width === 0) return;
  const image = ctx.createImageData(bitmap.width, bitmap.height);
  for (let i = 0; i < bitmap.data.length; i++) {
    if (!bitmap.data[i]) continue;
    image.data[i * 4] = 232;
    image.data[i * 4 + 1] = 234;
    image.data[i * 4 + 2] = 240;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

/** Parses a search query into the characters and hex prefix it can match. */
export function parseGlyphQuery(query: string): { chars: Set<number>; hex: string | null } {
  const q = query.trim();
  const hexMatch = /^(?:u\+)?([0-9a-f]{2,6})$/i.exec(q);
  return {
    chars: new Set([...q].map((ch) => ch.codePointAt(0)!)),
    hex: hexMatch ? hexMatch[1]!.toUpperCase() : null,
  };
}

export function matchesGlyphQuery(
  codepoint: number,
  query: ReturnType<typeof parseGlyphQuery>,
): boolean {
  if (query.chars.size === 0) return true;
  if (query.chars.has(codepoint)) return true;
  const ch = String.fromCodePoint(codepoint);
  if (
    query.chars.size === 1 &&
    [...query.chars].some((c) => String.fromCodePoint(c).toLowerCase() === ch.toLowerCase())
  ) {
    return true;
  }
  return (
    query.hex !== null &&
    codepoint.toString(16).toUpperCase().padStart(4, '0').startsWith(query.hex)
  );
}

export function createGlyphGrid(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const count = h('span', { class: 'panel-count' });
  const addButton = h(
    'button',
    {
      class: 'icon-btn',
      type: 'button',
      title: t('cmd.glyph.add'),
      'aria-label': t('cmd.glyph.add'),
    },
    '+',
  );
  const removeButton = h(
    'button',
    {
      class: 'icon-btn',
      type: 'button',
      title: t('cmd.glyph.remove'),
      'aria-label': t('cmd.glyph.remove'),
    },
    '−',
  );
  addButton.addEventListener('click', () => runCommand('glyph.add'));
  removeButton.addEventListener('click', () => runCommand('glyph.remove'));

  const search = h('input', {
    class: 'input glyph-search',
    type: 'search',
    placeholder: t('grid.search'),
    'aria-label': t('grid.search'),
    spellcheck: false,
    autocomplete: 'off',
  });
  const grid = h('div', { class: 'glyph-grid', role: 'listbox', 'aria-label': t('panel.glyphs') });
  const empty = h('p', { class: 'placeholder glyph-grid-empty' }, t('grid.noMatch'));
  const panel = h(
    'section',
    { class: 'panel glyphs', 'aria-label': t('panel.glyphs') },
    h(
      'header',
      { class: 'panel-title' },
      h('span', {}, t('panel.glyphs')),
      count,
      h('span', { class: 'spacer' }),
      addButton,
      removeButton,
    ),
    h('div', { class: 'glyph-search-row' }, search),
    h('div', { class: 'panel-body glyph-grid-scroll' }, grid, empty),
  );

  const cells = new Map<number, Cell>();
  let selected: number | null = null;
  let lastVisible: HTMLElement[] = [];

  function cellFor(codepoint: number): Cell {
    let cell = cells.get(codepoint);
    if (!cell) {
      const canvas = h('canvas', { class: 'glyph-thumb' });
      const element = h(
        'button',
        {
          class: 'glyph-cell',
          type: 'button',
          role: 'option',
          title: formatCodepoint(codepoint),
          'data-cp': codepoint,
        },
        h('span', { class: 'glyph-thumb-box' }, canvas),
        h('span', { class: 'glyph-cell-label' }, glyphLabel(codepoint)),
      );
      element.addEventListener('click', () => editor.selectGlyph(codepoint));
      cell = { element, canvas, glyph: null, cellHeight: 0 };
      cells.set(codepoint, cell);
    }
    return cell;
  }

  function render(): void {
    const font = editor.store.font;
    const { cellHeight } = font.metrics;
    const scale = Math.max(1, Math.floor(THUMB_HEIGHT / cellHeight));
    const query = parseGlyphQuery(search.value);
    const visible: HTMLElement[] = [];

    for (const codepoint of sortedCodepoints(font)) {
      const glyph = font.glyphs.get(codepoint)!;
      const cell = cellFor(codepoint);
      if (cell.glyph !== glyph || cell.cellHeight !== cellHeight) {
        drawThumbnail(cell.canvas, glyph.bitmap, scale);
        cell.element.classList.toggle('is-empty', isEmpty(glyph.bitmap));
        cell.element.classList.toggle(
          'is-warning',
          font.metrics.mode === 'monospace' && overflowsMonoCell(font.metrics, glyph),
        );
        cell.glyph = glyph;
        cell.cellHeight = cellHeight;
      }
      if (matchesGlyphQuery(codepoint, query)) visible.push(cell.element);
    }
    for (const codepoint of [...cells.keys()]) {
      if (!font.glyphs.has(codepoint)) cells.delete(codepoint);
    }

    // Re-attach cells only when the visible set changes (not on every pixel edit).
    if (visible.length !== lastVisible.length || visible.some((el, i) => el !== lastVisible[i])) {
      grid.replaceChildren(...visible);
      lastVisible = visible;
    }
    empty.hidden = visible.length > 0;
    count.textContent = t('grid.count', { count: font.glyphs.size });
    removeButton.disabled = editor.glyph === 0x20;
    updateSelection();
  }

  function updateSelection(): void {
    if (selected === editor.glyph && cells.get(selected)?.element.classList.contains('is-selected'))
      return;
    if (selected !== null) cells.get(selected)?.element.classList.remove('is-selected');
    selected = editor.glyph;
    const cell = cells.get(selected);
    if (cell) {
      cell.element.classList.add('is-selected');
      cell.element.setAttribute('aria-selected', 'true');
      if (cell.element.isConnected) cell.element.scrollIntoView({ block: 'nearest' });
    }
    for (const [cp, c] of cells) if (cp !== selected) c.element.removeAttribute('aria-selected');
  }

  search.addEventListener('input', render);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      // Jump to the first match.
      const first = grid.querySelector<HTMLElement>('.glyph-cell');
      const cp = first ? Number(first.dataset.cp) : NaN;
      if (Number.isFinite(cp)) editor.selectGlyph(cp);
    } else if (event.key === 'Escape') {
      search.value = '';
      render();
      search.blur();
    }
  });

  let lastFont = editor.store.font;
  disposers.push(
    editor.subscribe(() => {
      if (editor.store.font !== lastFont) {
        lastFont = editor.store.font;
        render();
      } else {
        updateSelection();
        removeButton.disabled = editor.glyph === 0x20;
      }
    }),
  );
  render();
  return panel;
}

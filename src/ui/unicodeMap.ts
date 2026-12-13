import { MAX_RANGE } from '../core/charsets';
import { addGlyphs, formatCodepoint, isValidCodepoint } from '../core/font';
import {
  BLOCKS,
  UNICODE_VERSION,
  type UnicodeBlock,
  addableCodepoints,
  addableCount,
  blockOf,
  categoryOf,
  coverageByBlock,
  displayChar,
  filterBlocks,
  isAddable,
  parseCodepointQuery,
} from '../core/unicode';
import type { Editor } from '../editor/editor';
import { type MessageKey, t } from '../i18n';
import { h } from './dom';
import { openDialog } from './dialog';
import { checkboxField } from './form';
import { drawThumbnail } from './glyphGrid';
import { applySafely } from './glyphPanel';

const COLUMNS = 16;
/** Row height in CSS pixels; must match `.umap-row` in main.css. */
const ROW_HEIGHT = 44;
/** Rows rendered above and below the visible ones, so fast scrolling does not show gaps. */
const OVERSCAN = 6;
const THUMB_HEIGHT = 28;

const PLANE_GROUPS: readonly { planes: readonly number[]; label: MessageKey }[] = [
  { planes: [0], label: 'umap.plane.bmp' },
  { planes: [1], label: 'umap.plane.smp' },
  { planes: [2], label: 'umap.plane.sip' },
  { planes: [3], label: 'umap.plane.tip' },
  { planes: [14], label: 'umap.plane.ssp' },
  { planes: [15, 16], label: 'umap.plane.pua' },
];

const hex = (cp: number): string => formatCodepoint(cp).slice(2);

// Kept for the session (not persisted): the dialog reopens where it was left.
let lastBlock: UnicodeBlock | null = null;
let lastShowMine = false;

/** The Unicode character map dialog (SPEC §4). Loaded on demand with its Unicode data. */
export function unicodeMapDialog(editor: Editor): void {
  const glyphs = editor.store.font.glyphs;
  const inFont = (cp: number): boolean => glyphs.has(cp);
  const canSelect = (cp: number): boolean => isAddable(cp) && !inFont(cp);

  let block = lastBlock ?? blockOf(editor.glyph) ?? BLOCKS[0]!;
  let focusCp =
    editor.glyph >= block.start && editor.glyph <= block.end ? editor.glyph : block.start;
  let hoverCp: number | null = null;
  let anchorCp: number | null = null;
  let gotoCp: number | null = null;
  const selected = new Set<number>();

  // --- Block list ---

  const coverage = coverageByBlock(glyphs.keys());
  const filter = h('input', {
    class: 'input umap-filter',
    type: 'search',
    placeholder: t('umap.filter'),
    'aria-label': t('umap.filter'),
    spellcheck: false,
    autocomplete: 'off',
  });
  const blockItems = new Map<UnicodeBlock, HTMLButtonElement>();
  const planeHeaders: { element: HTMLElement; blocks: UnicodeBlock[] }[] = [];
  const blockList = h('div', { class: 'umap-blocks', role: 'listbox' });
  for (const group of PLANE_GROUPS) {
    const blocks = BLOCKS.filter((b) => group.planes.includes(b.plane));
    const header = h('div', { class: 'umap-plane' }, t(group.label));
    planeHeaders.push({ element: header, blocks });
    blockList.append(header);
    for (const b of blocks) {
      const covered = coverage.get(b) ?? 0;
      const total = addableCount(b);
      const item = h(
        'button',
        {
          class: `umap-block${total > 0 && covered === total ? ' is-complete' : ''}`,
          type: 'button',
          role: 'option',
        },
        h('span', { class: 'umap-block-name' }, b.name),
        h('span', { class: 'umap-block-count' }, `${covered}/${total}`),
        h('span', { class: 'umap-block-range' }, `${formatCodepoint(b.start)}–${hex(b.end)}`),
      );
      item.addEventListener('click', () => showBlock(b, b.start));
      blockItems.set(b, item);
      blockList.append(item);
    }
  }
  const noBlocks = h('p', { class: 'placeholder', hidden: true }, t('umap.noBlocks'));
  blockList.append(noBlocks);

  // --- Character grid ---

  const blockTitle = h('span', { class: 'umap-title' });
  const blockRange = h('span', { class: 'umap-range' });
  const showMine = checkboxField(t('umap.showMine'), lastShowMine);
  const columnHeader = h(
    'div',
    { class: 'umap-row umap-columns', 'aria-hidden': 'true' },
    h('span'),
    ...Array.from({ length: COLUMNS }, (_, i) => h('span', {}, i.toString(16).toUpperCase())),
  );
  const rows = h('div', { class: 'umap-rows' });
  const scroller = h('div', { class: 'umap-scroll', role: 'grid' }, rows);

  // --- Details and footer ---

  const detailChar = h('div', { class: 'umap-detail-char' });
  const detailCode = h('div', { class: 'umap-detail-code' });
  const detailBlock = h('dd');
  const detailCategory = h('dd');
  const detailStatus = h('dd');
  const details = h(
    'div',
    { class: 'umap-details' },
    detailChar,
    detailCode,
    h(
      'dl',
      {},
      h('dt', {}, t('umap.block')),
      detailBlock,
      h('dt', {}, t('umap.category')),
      detailCategory,
      h('dt', {}, t('umap.status')),
      detailStatus,
    ),
  );
  const selectedLabel = h('span', { class: 'umap-selected' });
  const clearButton = h(
    'button',
    { class: 'btn btn-small', type: 'button' },
    t('umap.clearSelection'),
  );
  const limitHint = h('span', { class: 'field-hint', hidden: true });

  const dialog = openDialog({
    title: t('umap.title', { version: UNICODE_VERSION.replace(/\.0$/, '') }),
    className: 'dialog-umap',
    ignoreBackdrop: true,
    body: h(
      'div',
      { class: 'umap' },
      h('div', { class: 'umap-side' }, filter, blockList),
      h(
        'div',
        { class: 'umap-main' },
        h('div', { class: 'umap-head' }, blockTitle, blockRange, showMine.row),
        columnHeader,
        scroller,
      ),
      details,
      h('div', { class: 'umap-footer' }, selectedLabel, clearButton, limitHint),
    ),
    buttons: [
      { label: t('umap.addMissing', { count: 0 }), value: 'missing' },
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('umap.addSelected'), value: 'add', kind: 'primary' },
    ],
    submitValue: 'add',
    focus: filter,
    onButton: (value) => {
      const codepoints = value === 'missing' ? missingInBlock() : [...selected];
      return codepoints.length > 0 && codepoints.length <= MAX_RANGE;
    },
  });
  const missingButton = dialog.element.querySelector<HTMLButtonElement>('button[value="missing"]')!;

  function missingInBlock(): number[] {
    return addableCodepoints(block).filter((cp) => !inFont(cp));
  }

  // --- Rendering ---

  function renderRows(): void {
    const rowCount = (block.end - block.start + 1) / COLUMNS;
    const first = Math.max(0, Math.floor(scroller.scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(
      rowCount - 1,
      Math.ceil((scroller.scrollTop + scroller.clientHeight) / ROW_HEIGHT) + OVERSCAN,
    );
    const scale = Math.max(1, Math.floor(THUMB_HEIGHT / editor.store.font.metrics.cellHeight));
    const elements: HTMLElement[] = [];
    for (let r = first; r <= last; r++) {
      const rowStart = block.start + r * COLUMNS;
      const row = h(
        'div',
        { class: 'umap-row', role: 'row', style: `top: ${r * ROW_HEIGHT}px` },
        h('span', { class: 'umap-row-code' }, `${hex(rowStart).slice(0, -1)}x`),
      );
      for (let cp = rowStart; cp < rowStart + COLUMNS; cp++) row.append(renderCell(cp, scale));
      elements.push(row);
    }
    rows.replaceChildren(...elements);
  }

  function renderCell(cp: number, scale: number): HTMLElement {
    const has = inFont(cp);
    const classes = ['umap-cell'];
    if (has) classes.push('is-in-font');
    if (selected.has(cp)) classes.push('is-selected');
    if (!has && !isAddable(cp)) classes.push('is-disabled');
    const cell = h('button', {
      class: classes.join(' '),
      type: 'button',
      role: 'gridcell',
      tabindex: cp === focusCp ? 0 : -1,
      title: formatCodepoint(cp),
      'data-cp': cp,
      'aria-selected': selected.has(cp) ? 'true' : undefined,
    });
    const glyph = showMine.input.checked ? glyphs.get(cp) : undefined;
    if (glyph) {
      const canvas = h('canvas', { class: 'umap-thumb' });
      drawThumbnail(canvas, glyph.bitmap, scale);
      cell.append(canvas);
    } else {
      cell.textContent = displayChar(cp);
    }
    return cell;
  }

  function renderDetails(): void {
    const cp = hoverCp ?? focusCp;
    const category = categoryOf(cp);
    detailChar.textContent = displayChar(cp);
    detailCode.textContent = formatCodepoint(cp);
    detailBlock.textContent = blockOf(cp)?.name ?? t('umap.noBlock');
    detailCategory.textContent =
      category === null ? '—' : t(`umap.category.${category}` as MessageKey);
    detailStatus.textContent = t(
      inFont(cp)
        ? 'umap.status.inFont'
        : category === null
          ? 'umap.status.unassigned'
          : isValidCodepoint(cp)
            ? 'umap.status.missing'
            : 'umap.status.invalid',
    );
  }

  function renderFooter(): void {
    const missing = missingInBlock().length;
    missingButton.textContent = t('umap.addMissing', { count: missing });
    dialog.setDisabled('missing', missing === 0 || missing > MAX_RANGE);
    selectedLabel.textContent = t('umap.selected', { count: selected.size });
    clearButton.disabled = selected.size === 0;
    dialog.setDisabled('add', selected.size === 0 || selected.size > MAX_RANGE);
    // The footer hint is about the selection; the block button explains itself in a tooltip.
    const tooMany = t('umap.tooMany', { max: MAX_RANGE });
    limitHint.hidden = selected.size <= MAX_RANGE;
    limitHint.textContent = tooMany;
    missingButton.title = missing > MAX_RANGE ? tooMany : '';
  }

  function showBlock(next: UnicodeBlock, cp: number): void {
    block = next;
    focusCp = cp;
    hoverCp = null;
    for (const [b, item] of blockItems) {
      item.classList.toggle('is-active', b === block);
      item.setAttribute('aria-selected', String(b === block));
    }
    blockItems.get(block)?.scrollIntoView({ block: 'nearest' });
    blockTitle.textContent = block.name;
    blockRange.textContent = `${formatCodepoint(block.start)}–${hex(block.end)}`;
    rows.style.height = `${((block.end - block.start + 1) / COLUMNS) * ROW_HEIGHT}px`;
    const row = (cp - block.start) / COLUMNS;
    scroller.scrollTop = Math.max(0, Math.floor(row) * ROW_HEIGHT - scroller.clientHeight / 3);
    renderRows();
    renderDetails();
    renderFooter();
  }

  /** Moves the keyboard focus to a cell of the current block, scrolling it into view. */
  function focusCell(cp: number): void {
    focusCp = Math.min(block.end, Math.max(block.start, cp));
    const top = Math.floor((focusCp - block.start) / COLUMNS) * ROW_HEIGHT;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;
    renderRows();
    rows.querySelector<HTMLElement>(`[data-cp="${focusCp}"]`)?.focus();
    renderDetails();
  }

  // --- Interaction ---

  const cellOf = (target: EventTarget | null): number | null => {
    const cell = target instanceof Element ? target.closest<HTMLElement>('.umap-cell') : null;
    return cell ? Number(cell.dataset.cp) : null;
  };

  rows.addEventListener('click', (event) => {
    const cp = cellOf(event.target);
    if (cp === null) return;
    if (event.shiftKey && anchorCp !== null && anchorCp >= block.start && anchorCp <= block.end) {
      const [from, to] = anchorCp < cp ? [anchorCp, cp] : [cp, anchorCp];
      for (let c = from; c <= to; c++) if (canSelect(c)) selected.add(c);
    } else {
      if (canSelect(cp)) {
        if (selected.has(cp)) selected.delete(cp);
        else selected.add(cp);
      }
      anchorCp = cp;
    }
    focusCell(cp);
    renderFooter();
  });
  rows.addEventListener('focusin', (event) => {
    const cp = cellOf(event.target);
    if (cp !== null && cp !== focusCp) {
      focusCp = cp;
      renderDetails();
    }
  });
  rows.addEventListener('dblclick', (event) => {
    const cp = cellOf(event.target);
    if (cp === null || !inFont(cp)) return;
    gotoCp = cp;
    dialog.close('goto');
  });
  rows.addEventListener('mouseover', (event) => {
    const cp = cellOf(event.target);
    if (cp !== null && cp !== hoverCp) {
      hoverCp = cp;
      renderDetails();
    }
  });
  scroller.addEventListener('mouseleave', () => {
    hoverCp = null;
    renderDetails();
  });

  let scrollFrame = 0;
  scroller.addEventListener('scroll', () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const hadFocus = rows.contains(document.activeElement);
      renderRows();
      if (hadFocus) rows.querySelector<HTMLElement>(`[data-cp="${focusCp}"]`)?.focus();
    });
  });

  scroller.addEventListener('keydown', (event) => {
    const page = Math.max(1, Math.floor(scroller.clientHeight / ROW_HEIGHT)) * COLUMNS;
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -COLUMNS,
      ArrowDown: COLUMNS,
      PageUp: -page,
      PageDown: page,
    };
    const move = moves[event.key];
    if (move !== undefined) {
      event.preventDefault();
      focusCell(focusCp + move);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusCell(event.key === 'Home' ? block.start : block.end);
    } else if (event.key === 'Enter') {
      // Enter adds the selection (as in the other dialogs) instead of toggling the cell.
      event.preventDefault();
      dialog.element.querySelector<HTMLButtonElement>('button[value="add"]')?.click();
    }
  });

  showMine.input.addEventListener('change', () => {
    lastShowMine = showMine.input.checked;
    renderRows();
  });
  clearButton.addEventListener('click', () => {
    selected.clear();
    renderRows();
    renderFooter();
  });

  filter.addEventListener('input', () => {
    const cp = parseCodepointQuery(filter.value);
    const matches = new Set(cp === null ? filterBlocks(filter.value) : BLOCKS);
    for (const [b, item] of blockItems) item.hidden = !matches.has(b);
    for (const header of planeHeaders)
      header.element.hidden = !header.blocks.some((b) => matches.has(b));
    noBlocks.hidden = matches.size > 0;
    const target = cp === null ? undefined : blockOf(cp);
    if (cp !== null && target) showBlock(target, cp);
  });
  filter.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const cp = parseCodepointQuery(filter.value);
    if (cp === null) {
      const first = BLOCKS.find((b) => !blockItems.get(b)!.hidden);
      if (first && first !== block) showBlock(first, first.start);
    }
    focusCell(focusCp);
  });

  showBlock(block, focusCp);

  void dialog.result.then((value) => {
    lastBlock = block;
    if (value === 'goto' && gotoCp !== null) {
      editor.selectGlyph(gotoCp);
      return;
    }
    if (value !== 'add' && value !== 'missing') return;
    const codepoints = value === 'missing' ? missingInBlock() : [...selected];
    if (codepoints.length === 0) return;
    applySafely(editor, 'glyph.add', (font) => addGlyphs(font, codepoints));
    editor.selectGlyph(Math.min(...codepoints));
  });
}

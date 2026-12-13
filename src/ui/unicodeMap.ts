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
import type * as NameSearch from '../core/unicodeNameSearch';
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
const MAX_RESULTS = 2000;
/** Shorter queries would match most names and only slow typing down. */
const MIN_NAME_QUERY = 2;

const PLANE_GROUPS: readonly { planes: readonly number[]; label: MessageKey }[] = [
  { planes: [0], label: 'umap.plane.bmp' },
  { planes: [1], label: 'umap.plane.smp' },
  { planes: [2], label: 'umap.plane.sip' },
  { planes: [3], label: 'umap.plane.tip' },
  { planes: [14], label: 'umap.plane.ssp' },
  { planes: [15, 16], label: 'umap.plane.pua' },
];

const hex = (cp: number): string => formatCodepoint(cp).slice(2);

/** What the grid shows: a block, or name search results (block === null). */
interface GridView {
  block: UnicodeBlock | null;
  length: number;
  at(index: number): number | undefined;
  indexOf(cp: number): number;
}

function blockView(block: UnicodeBlock): GridView {
  const length = block.end - block.start + 1;
  return {
    block,
    length,
    at: (i) => (i >= 0 && i < length ? block.start + i : undefined),
    indexOf: (cp) => (cp >= block.start && cp <= block.end ? cp - block.start : -1),
  };
}

function resultsView(codepoints: readonly number[]): GridView {
  return {
    block: null,
    length: codepoints.length,
    at: (i) => codepoints[i],
    indexOf: (cp) => {
      // Results are in codepoint order.
      let lo = 0;
      let hi = codepoints.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const value = codepoints[mid]!;
        if (value === cp) return mid;
        if (value < cp) lo = mid + 1;
        else hi = mid - 1;
      }
      return -1;
    },
  };
}

// Kept for the session (not persisted): the dialog reopens where it was left.
let lastBlock: UnicodeBlock | null = null;
let lastShowMine = false;

/** The Unicode character map dialog (SPEC §4). Loaded on demand with its Unicode data. */
export function unicodeMapDialog(editor: Editor): void {
  const glyphs = editor.store.font.glyphs;
  const inFont = (cp: number): boolean => glyphs.has(cp);
  const canSelect = (cp: number): boolean => isAddable(cp) && !inFont(cp);

  // The last block shown, also while search results are on screen.
  let block = lastBlock ?? blockOf(editor.glyph) ?? BLOCKS[0]!;
  let view = blockView(block);
  let focusIndex = Math.max(0, view.indexOf(editor.glyph));
  let hoverCp: number | null = null;
  let anchorCp: number | null = null;
  let gotoCp: number | null = null;
  let results: NameSearch.NameSearchResult | null = null;
  // Character names arrive in a chunk of their own, after the dialog is up.
  let names: typeof NameSearch | null = null;
  const selected = new Set<number>();
  const focusCp = (): number => view.at(focusIndex) ?? 0;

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
  const resultsName = h('span', { class: 'umap-block-name' });
  const resultsItem = h(
    'button',
    { class: 'umap-block umap-results', type: 'button', role: 'option', hidden: true },
    resultsName,
  );
  resultsItem.addEventListener('click', () => showResults());
  const blockItems = new Map<UnicodeBlock, HTMLButtonElement>();
  const planeHeaders: { element: HTMLElement; blocks: UnicodeBlock[] }[] = [];
  const blockList = h('div', { class: 'umap-blocks', role: 'listbox' }, resultsItem);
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

  const viewTitle = h('span', { class: 'umap-title' });
  const viewSubtitle = h('span', { class: 'umap-range' });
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
  const detailName = h('div', { class: 'umap-detail-name' });
  const detailBlock = h('dd');
  const detailCategory = h('dd');
  const detailStatus = h('dd');
  const details = h(
    'div',
    { class: 'umap-details' },
    detailChar,
    detailCode,
    detailName,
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
        h('div', { class: 'umap-head' }, viewTitle, viewSubtitle, showMine.row),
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
      const codepoints = value === 'missing' ? missingInView() : [...selected];
      return codepoints.length > 0 && codepoints.length <= MAX_RANGE;
    },
  });
  const missingButton = dialog.element.querySelector<HTMLButtonElement>('button[value="missing"]')!;

  function missingInView(): number[] {
    if (view.block) return addableCodepoints(view.block).filter((cp) => !inFont(cp));
    return (results?.codepoints ?? []).filter(canSelect);
  }

  // --- Rendering ---

  function renderRows(): void {
    const rowCount = Math.ceil(view.length / COLUMNS);
    const first = Math.max(0, Math.floor(scroller.scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(
      rowCount - 1,
      Math.ceil((scroller.scrollTop + scroller.clientHeight) / ROW_HEIGHT) + OVERSCAN,
    );
    const scale = Math.max(1, Math.floor(THUMB_HEIGHT / editor.store.font.metrics.cellHeight));
    const elements: HTMLElement[] = [];
    for (let r = first; r <= last; r++) {
      const rowStart = r * COLUMNS;
      const code = view.block ? `${hex(view.block.start + rowStart).slice(0, -1)}x` : '';
      const row = h(
        'div',
        { class: 'umap-row', role: 'row', style: `top: ${r * ROW_HEIGHT}px` },
        h('span', { class: 'umap-row-code' }, code),
      );
      for (let i = rowStart; i < rowStart + COLUMNS; i++) {
        const cp = view.at(i);
        row.append(cp === undefined ? h('span') : renderCell(cp, i, scale));
      }
      elements.push(row);
    }
    rows.replaceChildren(...elements);
  }

  function renderCell(cp: number, index: number, scale: number): HTMLElement {
    const has = inFont(cp);
    const classes = ['umap-cell'];
    if (has) classes.push('is-in-font');
    if (selected.has(cp)) classes.push('is-selected');
    if (!has && !isAddable(cp)) classes.push('is-disabled');
    const name = names?.characterName(cp);
    const cell = h('button', {
      class: classes.join(' '),
      type: 'button',
      role: 'gridcell',
      tabindex: index === focusIndex ? 0 : -1,
      title: name ? `${formatCodepoint(cp)} ${name}` : formatCodepoint(cp),
      'data-cp': cp,
      'data-index': index,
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
    const cp = hoverCp ?? focusCp();
    const category = categoryOf(cp);
    detailChar.textContent = displayChar(cp);
    detailCode.textContent = formatCodepoint(cp);
    detailName.textContent = names?.characterName(cp) ?? '';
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
    const missing = missingInView().length;
    missingButton.textContent = t(view.block ? 'umap.addMissing' : 'umap.addMissingResults', {
      count: missing,
    });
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

  /** Shows a block or the results in the grid, with the focus on the given index. */
  function setView(next: GridView, index: number): void {
    view = next;
    focusIndex = Math.min(Math.max(0, index), view.length - 1);
    hoverCp = null;
    for (const [b, item] of blockItems) {
      item.classList.toggle('is-active', b === view.block);
      item.setAttribute('aria-selected', String(b === view.block));
    }
    resultsItem.classList.toggle('is-active', view.block === null);
    resultsItem.setAttribute('aria-selected', String(view.block === null));
    (view.block ? blockItems.get(view.block) : resultsItem)?.scrollIntoView({ block: 'nearest' });
    if (view.block) {
      viewTitle.textContent = view.block.name;
      viewSubtitle.textContent = `${formatCodepoint(view.block.start)}–${hex(view.block.end)}`;
    } else {
      const total = results?.total ?? 0;
      viewTitle.textContent = t('umap.results', { count: total });
      viewSubtitle.textContent =
        total > MAX_RESULTS ? t('umap.resultsLimit', { max: MAX_RESULTS }) : '';
    }
    columnHeader.classList.toggle('is-hidden', view.block === null);
    rows.style.height = `${Math.ceil(view.length / COLUMNS) * ROW_HEIGHT}px`;
    const row = Math.floor(focusIndex / COLUMNS);
    scroller.scrollTop = Math.max(0, row * ROW_HEIGHT - scroller.clientHeight / 3);
    renderRows();
    renderDetails();
    renderFooter();
  }

  function showBlock(next: UnicodeBlock, cp: number): void {
    block = next;
    setView(blockView(next), cp - next.start);
  }

  function showResults(): void {
    if (results && results.total > 0) setView(resultsView(results.codepoints), 0);
  }

  /** Moves the keyboard focus to a cell of the current view, scrolling it into view. */
  function focusCell(index: number): void {
    focusIndex = Math.min(view.length - 1, Math.max(0, index));
    const top = Math.floor(focusIndex / COLUMNS) * ROW_HEIGHT;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;
    renderRows();
    rows.querySelector<HTMLElement>(`[data-index="${focusIndex}"]`)?.focus();
    renderDetails();
  }

  // --- Interaction ---

  const cellOf = (target: EventTarget | null): { cp: number; index: number } | null => {
    const cell = target instanceof Element ? target.closest<HTMLElement>('.umap-cell') : null;
    return cell ? { cp: Number(cell.dataset.cp), index: Number(cell.dataset.index) } : null;
  };

  rows.addEventListener('click', (event) => {
    const cell = cellOf(event.target);
    if (!cell) return;
    const anchor = anchorCp === null ? -1 : view.indexOf(anchorCp);
    if (event.shiftKey && anchor >= 0) {
      const [from, to] = anchor < cell.index ? [anchor, cell.index] : [cell.index, anchor];
      for (let i = from; i <= to; i++) {
        const cp = view.at(i);
        if (cp !== undefined && canSelect(cp)) selected.add(cp);
      }
    } else {
      if (canSelect(cell.cp)) {
        if (selected.has(cell.cp)) selected.delete(cell.cp);
        else selected.add(cell.cp);
      }
      anchorCp = cell.cp;
    }
    focusCell(cell.index);
    renderFooter();
  });
  rows.addEventListener('focusin', (event) => {
    const cell = cellOf(event.target);
    if (cell && cell.index !== focusIndex) {
      focusIndex = cell.index;
      renderDetails();
    }
  });
  rows.addEventListener('dblclick', (event) => {
    const cell = cellOf(event.target);
    if (!cell || !inFont(cell.cp)) return;
    gotoCp = cell.cp;
    dialog.close('goto');
  });
  rows.addEventListener('mouseover', (event) => {
    const cell = cellOf(event.target);
    if (cell && cell.cp !== hoverCp) {
      hoverCp = cell.cp;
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
      if (hadFocus) rows.querySelector<HTMLElement>(`[data-index="${focusIndex}"]`)?.focus();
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
      focusCell(focusIndex + move);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusCell(event.key === 'Home' ? 0 : view.length - 1);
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

  function applyFilter(): void {
    const query = filter.value;
    const cp = parseCodepointQuery(query);
    const matches = new Set(cp === null ? filterBlocks(query) : BLOCKS);
    for (const [b, item] of blockItems) item.hidden = !matches.has(b);
    for (const header of planeHeaders)
      header.element.hidden = !header.blocks.some((b) => matches.has(b));

    results =
      cp === null && names && query.trim().length >= MIN_NAME_QUERY
        ? names.searchNames(query, MAX_RESULTS)
        : null;
    const hasResults = results !== null && results.total > 0;
    resultsItem.hidden = !hasResults;
    resultsName.textContent = t('umap.results', { count: results?.total ?? 0 });
    noBlocks.hidden = matches.size > 0 || hasResults;

    const target = cp === null ? undefined : blockOf(cp);
    if (target) showBlock(target, cp!);
    else if (hasResults) showResults();
    else if (view.block === null) showBlock(block, block.start);
  }

  filter.addEventListener('input', applyFilter);
  filter.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (parseCodepointQuery(filter.value) === null && view.block !== null && !results?.total) {
      const first = BLOCKS.find((b) => !blockItems.get(b)!.hidden);
      if (first && first !== view.block) showBlock(first, first.start);
    }
    focusCell(focusIndex);
  });

  setView(view, focusIndex);

  void import('../core/unicodeNameSearch').then((module) => {
    if (!dialog.element.isConnected) return;
    names = module;
    renderRows();
    renderDetails();
    if (filter.value.trim()) applyFilter();
  });

  void dialog.result.then((value) => {
    lastBlock = block;
    if (value === 'goto' && gotoCp !== null) {
      editor.selectGlyph(gotoCp);
      return;
    }
    if (value !== 'add' && value !== 'missing') return;
    const codepoints = value === 'missing' ? missingInView() : [...selected];
    if (codepoints.length === 0) return;
    applySafely(editor, 'glyph.add', (font) => addGlyphs(font, codepoints));
    editor.selectGlyph(Math.min(...codepoints));
  });
}

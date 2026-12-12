import { getPixel } from '../core/bitmap';
import { CHARSETS, type CharsetId, MAX_RANGE, parseCodepoints } from '../core/charsets';
import {
  DEFAULT_META,
  DEFAULT_METRICS,
  type Font,
  type FontMeta,
  type FontMetrics,
  LIMITS,
  addGlyphs,
  changeCellHeight,
  createFont,
  setMeta,
} from '../core/font';
import type { App } from '../app';
import type { Editor } from '../editor/editor';
import { type MessageKey, t } from '../i18n';
import { h } from './dom';
import { openDialog } from './dialog';
import { checkboxField, numberField, selectField, textField } from './form';
import { applySafely } from './glyphPanel';

const CHARSET_IDS: readonly CharsetId[] = ['basic-latin', 'latin-1', 'polish', 'latin-ext-a'];
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const intValue = (input: HTMLInputElement, fallback: number): number => {
  const value = Number.parseInt(input.value, 10);
  return Number.isFinite(value) ? value : fallback;
};

/** Vertical metrics suggested for a cell height (matches the defaults at 12 px). */
export function suggestMetrics(
  cellHeight: number,
): Pick<FontMetrics, 'baseline' | 'xHeight' | 'capHeight'> {
  const baseline = clamp(Math.round(cellHeight * 0.25), 0, cellHeight - 1);
  const capHeight = clamp(
    cellHeight - baseline - Math.max(1, Math.round(cellHeight * 0.15)),
    1,
    cellHeight - baseline,
  );
  const xHeight = clamp(Math.round(capHeight * 0.72), 1, capHeight);
  return { baseline, xHeight, capHeight };
}

// --- New project ---------------------------------------------------------------

export async function newProjectDialog(app: App): Promise<void> {
  const dirty = app.store.dirty;
  const family = textField({ label: t('font.family'), value: DEFAULT_META.familyName, wide: true });
  const cellHeight = numberField({
    label: t('font.cellHeight'),
    value: DEFAULT_METRICS.cellHeight,
    min: LIMITS.cellHeightMin,
    max: LIMITS.cellHeightMax,
    hint: 'px',
  });
  const baseline = numberField({
    label: t('font.baseline'),
    value: DEFAULT_METRICS.baseline,
    min: 0,
    hint: 'px',
  });
  const xHeight = numberField({
    label: t('font.xHeight'),
    value: DEFAULT_METRICS.xHeight,
    min: 0,
    hint: 'px',
  });
  const capHeight = numberField({
    label: t('font.capHeight'),
    value: DEFAULT_METRICS.capHeight,
    min: 0,
    hint: 'px',
  });
  const mode = selectField({
    label: t('font.mode'),
    value: DEFAULT_METRICS.mode,
    options: [
      { value: 'proportional', label: t('font.mode.proportional') },
      { value: 'monospace', label: t('font.mode.monospace') },
    ],
  });
  const letterSpacing = numberField({
    label: t('font.letterSpacing'),
    value: DEFAULT_METRICS.letterSpacing,
    hint: 'px',
  });
  const monoAdvance = numberField({
    label: t('font.monoAdvance'),
    value: DEFAULT_METRICS.monoAdvance,
    min: 1,
    max: LIMITS.monoAdvanceMax,
    hint: 'px',
  });
  const charsets = CHARSET_IDS.map((id) => ({
    id,
    field: checkboxField(
      t(`charset.${id}` as MessageKey),
      id === 'basic-latin',
      String(CHARSETS[id].length),
    ),
  }));

  const syncMode = (): void => {
    letterSpacing.row.hidden = mode.input.value === 'monospace';
    monoAdvance.row.hidden = mode.input.value !== 'monospace';
  };
  mode.input.addEventListener('change', syncMode);
  syncMode();
  // Changing the height re-suggests the vertical metrics.
  cellHeight.input.addEventListener('change', () => {
    const height = clamp(
      intValue(cellHeight.input, DEFAULT_METRICS.cellHeight),
      LIMITS.cellHeightMin,
      LIMITS.cellHeightMax,
    );
    cellHeight.input.value = String(height);
    const suggested = suggestMetrics(height);
    baseline.input.value = String(suggested.baseline);
    xHeight.input.value = String(suggested.xHeight);
    capHeight.input.value = String(suggested.capHeight);
  });

  const error = h('p', { class: 'field-error', hidden: true });
  const body = h(
    'div',
    { class: 'form' },
    dirty ? h('p', { class: 'field-warning' }, t('newProject.discardWarning')) : null,
    family.row,
    cellHeight.row,
    baseline.row,
    xHeight.row,
    capHeight.row,
    mode.row,
    letterSpacing.row,
    monoAdvance.row,
    h('h3', { class: 'form-section' }, t('newProject.charsets')),
    ...charsets.map((c) => c.field.row),
    error,
  );

  let created: Font | null = null;
  const dialog = openDialog({
    title: t('newProject.title'),
    body,
    className: 'dialog-form',
    buttons: [
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('dialog.create'), value: 'create', kind: dirty ? 'danger' : 'primary' },
    ],
    onButton: () => {
      try {
        created = createFont({
          meta: { familyName: family.input.value.trim() || DEFAULT_META.familyName },
          metrics: {
            cellHeight: intValue(cellHeight.input, DEFAULT_METRICS.cellHeight),
            baseline: intValue(baseline.input, DEFAULT_METRICS.baseline),
            xHeight: intValue(xHeight.input, DEFAULT_METRICS.xHeight),
            capHeight: intValue(capHeight.input, DEFAULT_METRICS.capHeight),
            mode: mode.input.value === 'monospace' ? 'monospace' : 'proportional',
            letterSpacing: intValue(letterSpacing.input, DEFAULT_METRICS.letterSpacing),
            monoAdvance: intValue(monoAdvance.input, DEFAULT_METRICS.monoAdvance),
          },
          codepoints: charsets.filter((c) => c.field.input.checked).flatMap((c) => CHARSETS[c.id]),
        });
        return true;
      } catch (e) {
        error.textContent = t('font.invalid', {
          detail: e instanceof Error ? e.message : String(e),
        });
        error.hidden = false;
        return false;
      }
    },
  });
  if ((await dialog.result) === 'create' && created) app.newProject(created);
}

// --- Add glyphs ------------------------------------------------------------------

export async function addGlyphsDialog(editor: Editor): Promise<void> {
  const font = editor.store.font;
  const input = textField({
    label: t('addGlyphs.input'),
    value: '',
    placeholder: t('addGlyphs.placeholder'),
    wide: true,
  });
  const status = h('p', { class: 'field-hint dialog-status' });
  const presets = CHARSET_IDS.map((id) => {
    const missing = CHARSETS[id].filter((cp) => !font.glyphs.has(cp)).length;
    return {
      id,
      field: checkboxField(
        t(`charset.${id}` as MessageKey),
        false,
        t('addGlyphs.missing', { count: missing }),
      ),
      missing,
    };
  });
  for (const preset of presets) preset.field.input.disabled = preset.missing === 0;

  /** Codepoints to add (new ones only), or an error message. */
  const collect = (): { codepoints: number[] } | { error: string } => {
    const parsed = parseCodepoints(input.input.value);
    if (!parsed.ok) {
      const { code, token } = parsed.error;
      return { error: t(`addGlyphs.error.${code}` as MessageKey, { token, max: MAX_RANGE }) };
    }
    const all = new Set(parsed.codepoints);
    for (const preset of presets)
      if (preset.field.input.checked) CHARSETS[preset.id].forEach((cp) => all.add(cp));
    return { codepoints: [...all].filter((cp) => !font.glyphs.has(cp)) };
  };

  const dialog = openDialog({
    title: t('addGlyphs.title'),
    body: h(
      'div',
      { class: 'form' },
      input.row,
      h('h3', { class: 'form-section' }, t('newProject.charsets')),
      ...presets.map((p) => p.field.row),
      status,
    ),
    className: 'dialog-form',
    buttons: [
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('dialog.add'), value: 'add', kind: 'primary' },
    ],
    onButton: () => {
      const result = collect();
      return 'codepoints' in result && result.codepoints.length > 0;
    },
  });

  const update = (): void => {
    const result = collect();
    status.classList.toggle('field-error', 'error' in result);
    status.textContent =
      'error' in result
        ? result.error
        : t('addGlyphs.newCount', { count: result.codepoints.length });
    dialog.setDisabled('add', !('codepoints' in result) || result.codepoints.length === 0);
  };
  input.input.addEventListener('input', update);
  for (const preset of presets) preset.field.input.addEventListener('change', update);
  update();

  if ((await dialog.result) !== 'add') return;
  const result = collect();
  if (!('codepoints' in result) || result.codepoints.length === 0) return;
  applySafely(editor, 'glyph.add', (f) => addGlyphs(f, result.codepoints));
  const first = Math.min(...result.codepoints);
  editor.selectGlyph(first);
}

// --- Font settings (metadata) --------------------------------------------------------

const META_FIELDS: readonly { key: keyof FontMeta; label: MessageKey }[] = [
  { key: 'familyName', label: 'font.family' },
  { key: 'styleName', label: 'font.style' },
  { key: 'version', label: 'font.version' },
  { key: 'designer', label: 'font.designer' },
  { key: 'copyright', label: 'font.copyright' },
  { key: 'license', label: 'font.license' },
  { key: 'licenseUrl', label: 'font.licenseUrl' },
];

export async function fontSettingsDialog(editor: Editor): Promise<void> {
  const meta = editor.store.font.meta;
  const fields = META_FIELDS.map(({ key, label }) => ({
    key,
    field: textField({ label: t(label), value: meta[key], wide: true }),
  }));
  const dialog = openDialog({
    title: t('fontSettings.title'),
    body: h('div', { class: 'form' }, ...fields.map((f) => f.field.row)),
    className: 'dialog-form',
    buttons: [
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('dialog.apply'), value: 'apply', kind: 'primary' },
    ],
  });
  if ((await dialog.result) !== 'apply') return;
  const patch: Partial<Record<keyof FontMeta, string>> = {};
  for (const { key, field } of fields) {
    const value = field.input.value.trim();
    if (value !== meta[key]) patch[key] = value;
  }
  if (Object.keys(patch).length > 0)
    applySafely(editor, 'font.meta', (font) => setMeta(font, patch));
}

// --- Cell height -----------------------------------------------------------------------

/** Whether any glyph has on-pixels in rows that a height change would remove. */
export function heightChangeCrops(
  font: Font,
  cellHeight: number,
  anchor: 'top' | 'bottom',
): boolean {
  const removed = font.metrics.cellHeight - cellHeight;
  if (removed <= 0) return false;
  const rows =
    anchor === 'top'
      ? Array.from({ length: removed }, (_, i) => i)
      : Array.from({ length: removed }, (_, i) => font.metrics.cellHeight - 1 - i);
  for (const glyph of font.glyphs.values()) {
    for (const y of rows) {
      for (let x = 0; x < glyph.bitmap.width; x++) if (getPixel(glyph.bitmap, x, y)) return true;
    }
  }
  return false;
}

export async function cellHeightDialog(editor: Editor): Promise<void> {
  const font = editor.store.font;
  const height = numberField({
    label: t('cellHeight.new'),
    value: font.metrics.cellHeight,
    min: LIMITS.cellHeightMin,
    max: LIMITS.cellHeightMax,
    hint: 'px',
  });
  const anchor = selectField<'top' | 'bottom'>({
    label: t('cellHeight.anchor'),
    value: 'top',
    options: [
      { value: 'top', label: t('cellHeight.top') },
      { value: 'bottom', label: t('cellHeight.bottom') },
    ],
  });
  const result = h('p', { class: 'field-hint' });
  const warning = h('p', { class: 'field-warning' }, t('cellHeight.cropWarning'));

  const values = (): { cellHeight: number; anchor: 'top' | 'bottom' } => ({
    cellHeight: clamp(
      intValue(height.input, font.metrics.cellHeight),
      LIMITS.cellHeightMin,
      LIMITS.cellHeightMax,
    ),
    anchor: anchor.input.value === 'bottom' ? 'bottom' : 'top',
  });
  const update = (): void => {
    const v = values();
    const preview = changeCellHeight(font, v.cellHeight, v.anchor);
    result.textContent = t('cellHeight.result', { baseline: preview.metrics.baseline });
    warning.hidden = !heightChangeCrops(font, v.cellHeight, v.anchor);
  };
  height.input.addEventListener('input', update);
  anchor.input.addEventListener('change', update);
  update();

  const dialog = openDialog({
    title: t('cellHeight.title'),
    body: h('div', { class: 'form' }, height.row, anchor.row, result, warning),
    className: 'dialog-form',
    buttons: [
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('dialog.apply'), value: 'apply', kind: 'primary' },
    ],
  });
  if ((await dialog.result) !== 'apply') return;
  const v = values();
  applySafely(editor, 'font.cellHeight', (f) => changeCellHeight(f, v.cellHeight, v.anchor));
}

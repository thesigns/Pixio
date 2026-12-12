import { type FontMetrics, ascent, setMeta, setMetrics } from '../core/font';
import { suggestMonoAdvance } from '../core/metrics';
import type { Editor } from '../editor/editor';
import { t } from '../i18n';
import { runCommand } from './commands';
import { h } from './dom';
import { numberField, selectField, syncInput, textField } from './form';
import { applySafely } from './glyphPanel';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Font-wide settings used while drawing: name, mode, spacing and vertical metrics. */
export function createFontPanel(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const store = editor.store;
  const metrics = (): FontMetrics => store.font.metrics;

  const patchMetrics = (label: string, patch: Partial<Omit<FontMetrics, 'cellHeight'>>): void => {
    applySafely(editor, label, (font) => setMetrics(font, patch));
    sync();
  };

  const family = textField({
    label: t('font.family'),
    value: '',
    onChange: (value) => {
      applySafely(editor, 'font.meta', (font) => setMeta(font, { familyName: value.trim() }));
      sync();
    },
  });
  const mode = selectField({
    label: t('font.mode'),
    value: metrics().mode,
    options: [
      { value: 'proportional', label: t('font.mode.proportional') },
      { value: 'monospace', label: t('font.mode.monospace') },
    ],
    onChange: (value) =>
      patchMetrics(
        'font.mode',
        // Switching to monospace suggests the most common advance as the cell width.
        value === 'monospace'
          ? { mode: value, monoAdvance: suggestMonoAdvance(store.font) }
          : { mode: value },
      ),
  });
  const letterSpacing = numberField({
    label: t('font.letterSpacing'),
    value: 0,
    hint: 'px',
    onChange: (value) =>
      patchMetrics('font.letterSpacing', { letterSpacing: clamp(value, -32, 64) }),
  });
  const monoAdvance = numberField({
    label: t('font.monoAdvance'),
    value: 0,
    min: 1,
    max: 255,
    hint: 'px',
    onChange: (value) => patchMetrics('font.monoAdvance', { monoAdvance: clamp(value, 1, 255) }),
  });
  const cellHeight = h('output', { class: 'field-value' });
  const changeHeight = h(
    'button',
    { class: 'btn btn-small', type: 'button' },
    t('font.changeHeight'),
  );
  changeHeight.addEventListener('click', () => runCommand('font.cellHeight'));

  const baseline = numberField({
    label: t('font.baseline'),
    value: 0,
    min: 0,
    hint: 'px',
    onChange: (value) => {
      const m = metrics();
      const b = clamp(value, 0, m.cellHeight - 1);
      const up = m.cellHeight - b;
      // Keep the guides inside the new ascent.
      patchMetrics('font.baseline', {
        baseline: b,
        xHeight: Math.min(m.xHeight, up),
        capHeight: Math.min(m.capHeight, up),
      });
    },
  });
  const xHeight = numberField({
    label: t('font.xHeight'),
    value: 0,
    min: 0,
    hint: 'px',
    onChange: (value) =>
      patchMetrics('font.xHeight', { xHeight: clamp(value, 0, ascent(metrics())) }),
  });
  const capHeight = numberField({
    label: t('font.capHeight'),
    value: 0,
    min: 0,
    hint: 'px',
    onChange: (value) =>
      patchMetrics('font.capHeight', { capHeight: clamp(value, 0, ascent(metrics())) }),
  });

  const settings = h('button', { class: 'btn btn-small', type: 'button' }, t('cmd.font.settings'));
  settings.addEventListener('click', () => runCommand('font.settings'));

  const body = h(
    'div',
    { class: 'panel-body form' },
    family.row,
    mode.row,
    letterSpacing.row,
    monoAdvance.row,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, t('font.cellHeight')),
      cellHeight,
      changeHeight,
    ),
    baseline.row,
    xHeight.row,
    capHeight.row,
    h('div', { class: 'form-actions' }, settings),
  );

  function sync(): void {
    const font = store.font;
    const m = font.metrics;
    syncInput(family.input, font.meta.familyName);
    syncInput(mode.input, m.mode);
    letterSpacing.row.hidden = m.mode === 'monospace';
    monoAdvance.row.hidden = m.mode !== 'monospace';
    syncInput(letterSpacing.input, String(m.letterSpacing));
    syncInput(monoAdvance.input, String(m.monoAdvance));
    cellHeight.textContent = `${m.cellHeight} px`;
    baseline.input.max = String(m.cellHeight - 1);
    syncInput(baseline.input, String(m.baseline));
    xHeight.input.max = String(ascent(m));
    capHeight.input.max = String(ascent(m));
    syncInput(xHeight.input, String(m.xHeight));
    syncInput(capHeight.input, String(m.capHeight));
  }

  let lastFont = store.font;
  disposers.push(
    editor.subscribe(() => {
      if (store.font === lastFont) return;
      lastFont = store.font;
      sync();
    }),
  );
  sync();
  return h(
    'section',
    { class: 'panel font-props', 'aria-label': t('panel.font') },
    h('header', { class: 'panel-title' }, t('panel.font')),
    body,
  );
}

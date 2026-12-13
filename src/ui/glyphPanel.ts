import { type Font, type Glyph, LIMITS, formatCodepoint, setGlyph } from '../core/font';
import { maxGlyphWidth, resizeGlyphColumns } from '../core/glyphOps';
import { advanceWidth, overflowsMonoCell } from '../core/metrics';
import { glyphLabel } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import { t } from '../i18n';
import { h } from './dom';
import { checkboxField, numberField, syncInput } from './form';
import { showToast } from './toast';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Applies a document change, reporting validation errors instead of throwing. */
export function applySafely(
  editor: Editor,
  label: string,
  fn: (font: Font) => Font,
  glyph?: number,
): void {
  try {
    editor.store.apply(label, fn, glyph);
  } catch (error) {
    showToast(
      t('font.invalid', { detail: error instanceof Error ? error.message : String(error) }),
      'error',
    );
  }
}

/**
 * The character a one-character field should keep after an edit: the one just typed or pasted,
 * i.e. the last code point before the caret, falling back to the first one. Whitespace counts
 * as clearing the field.
 */
export function pickTypedChar(value: string, caret: number): string | null {
  const ch = [...value.slice(0, caret)].at(-1) ?? [...value][0];
  return ch === undefined || ch.trim() === '' ? null : ch;
}

/** Properties of the current glyph: size, spacing and the reference glyph. */
export function createGlyphPanel(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const char = h('span', { class: 'glyph-char' });
  const code = h('span', { class: 'glyph-code' });

  const updateGlyph = (label: string, fn: (glyph: Glyph) => Glyph): void => {
    const glyph = editor.currentGlyph();
    if (glyph) applySafely(editor, label, (font) => setGlyph(font, fn(glyph)), editor.glyph);
    sync(); // revert inputs if the change was rejected or clamped
  };

  const width = numberField({
    label: t('glyph.width'),
    value: 0,
    min: 0,
    max: LIMITS.glyphWidthMax,
    hint: 'px',
    onChange: (value) =>
      updateGlyph('glyph.width', (g) =>
        resizeGlyphColumns(g, 'right', clamp(value, 0, maxGlyphWidth(g)) - g.bitmap.width),
      ),
  });
  const leftBearing = numberField({
    label: t('glyph.leftBearing'),
    value: 0,
    min: LIMITS.leftBearingMin,
    max: LIMITS.extentMax,
    hint: 'px',
    onChange: (value) =>
      updateGlyph('glyph.leftBearing', (g) => ({
        ...g,
        leftBearing: clamp(value, LIMITS.leftBearingMin, LIMITS.extentMax - g.bitmap.width),
      })),
  });
  const advanceAdjust = numberField({
    label: t('glyph.advanceAdjust'),
    value: 0,
    min: LIMITS.advanceAdjustMin,
    max: LIMITS.advanceAdjustMax,
    hint: 'px',
    onChange: (value) =>
      updateGlyph('glyph.advanceAdjust', (g) => ({
        ...g,
        advanceAdjust: clamp(value, LIMITS.advanceAdjustMin, LIMITS.advanceAdjustMax),
      })),
  });
  const advance = h('output', { class: 'field-value' });
  const warning = h('p', { class: 'field-warning' }, t('glyph.monoOverflow'));

  // Reference glyph (onion skin)
  const refInput = h('input', {
    class: 'input input-char',
    type: 'text',
    spellcheck: false,
    autocomplete: 'off',
    'aria-label': t('glyph.referenceChar'),
  });
  const refHint = h('span', { class: 'field-hint' });
  // A typed character missing from the font: shown as an error until the field loses focus.
  let refMissing = false;
  const refShow = checkboxField(t('glyph.referenceShow'), false);
  const refOpacity = h('input', {
    class: 'range',
    type: 'range',
    min: 5,
    max: 100,
    step: 5,
    'aria-label': t('glyph.referenceOpacity'),
  });
  refInput.addEventListener('focus', () => refInput.select());
  refInput.addEventListener('input', () => {
    const ch = pickTypedChar(refInput.value, refInput.selectionStart ?? refInput.value.length);
    refInput.value = ch ?? '';
    const cp = ch === null ? null : ch.codePointAt(0)!;
    refMissing = cp !== null && !editor.store.font.glyphs.has(cp);
    editor.setView(
      cp === null || refMissing
        ? { referenceGlyph: null, reference: false }
        : { referenceGlyph: cp, reference: true },
    );
    sync(); // the view may not change (e.g. a second missing character)
  });
  refInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === 'Escape') refInput.blur();
  });
  refInput.addEventListener('blur', () => {
    refMissing = false;
    sync();
  });
  refShow.input.addEventListener('change', () =>
    editor.setView({ reference: refShow.input.checked }),
  );
  refOpacity.addEventListener('input', () =>
    editor.setView({ referenceOpacity: Number(refOpacity.value) / 100 }),
  );

  const body = h(
    'div',
    { class: 'panel-body form' },
    h('div', { class: 'glyph-heading' }, char, code),
    width.row,
    leftBearing.row,
    advanceAdjust.row,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, t('glyph.advance')), advance),
    warning,
    h('h3', { class: 'form-section' }, t('glyph.reference')),
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, t('glyph.referenceChar')),
      refInput,
      refHint,
    ),
    refShow.row,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, t('glyph.referenceOpacity')),
      refOpacity,
    ),
  );

  function sync(): void {
    const font = editor.store.font;
    const glyph = editor.currentGlyph();
    if (!glyph) return;
    const mono = font.metrics.mode === 'monospace';
    char.textContent = glyphLabel(glyph.codepoint);
    code.textContent = formatCodepoint(glyph.codepoint);
    syncInput(width.input, String(glyph.bitmap.width));
    width.input.max = String(maxGlyphWidth(glyph));
    syncInput(leftBearing.input, String(glyph.leftBearing));
    syncInput(advanceAdjust.input, String(glyph.advanceAdjust));
    advanceAdjust.input.disabled = mono;
    advance.textContent = `${advanceWidth(font.metrics, glyph)} px`;
    warning.hidden = !(mono && overflowsMonoCell(font.metrics, glyph));

    const ref = editor.view.referenceGlyph;
    // Keep a missing character visible next to its error until the field is left.
    if (!refMissing) syncInput(refInput, ref === null ? '' : String.fromCodePoint(ref));
    refInput.classList.toggle('is-invalid', refMissing);
    refHint.textContent = refMissing
      ? t('glyph.referenceMissing')
      : ref === null
        ? ''
        : formatCodepoint(ref);
    refShow.input.checked = editor.view.reference;
    refShow.input.disabled = ref === null;
    syncInput(refOpacity, String(Math.round(editor.view.referenceOpacity * 100)));
  }

  disposers.push(editor.subscribe(sync));
  sync();
  return h(
    'section',
    { class: 'panel glyph-props', 'aria-label': t('panel.glyph') },
    h('header', { class: 'panel-title' }, t('panel.glyph')),
    body,
  );
}

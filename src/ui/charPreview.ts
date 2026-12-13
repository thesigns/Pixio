import { formatCodepoint } from '../core/font';
import { glyphLabel } from '../editor/canvas';
import { type Editor, PREVIEW_FONTS } from '../editor/editor';
import { type MessageKey, t } from '../i18n';
import { runCommand } from './commands';
import { h } from './dom';

/** The character as the preview shows it: combining marks on a dotted circle. */
export function previewLabel(codepoint: number): string {
  const label = glyphLabel(codepoint);
  return /^\p{M}$/u.test(label) ? `◌${label}` : label;
}

/**
 * Large preview of the current character in a system font, in the corner of the canvas area
 * (SPEC §5.2). It lets pointer events through, except on its font switch.
 */
export function createCharPreview(
  editor: Editor,
  area: HTMLElement,
  disposers: (() => void)[],
): HTMLElement {
  const char = h('div', { class: 'char-preview-char' });
  const code = h('span', { class: 'char-preview-code' });
  const fontButton = h('button', {
    class: 'char-preview-font',
    type: 'button',
    title: t('charPreview.switch'),
  });
  const box = h(
    'div',
    { class: 'char-preview', 'aria-hidden': 'true' },
    char,
    h('div', { class: 'char-preview-footer' }, code, fontButton),
  );

  // Keep the keyboard focus on the canvas, so Space-to-pan and tool keys keep working.
  fontButton.addEventListener('pointerdown', (event) => event.preventDefault());
  fontButton.addEventListener('click', () => {
    const next = PREVIEW_FONTS[(PREVIEW_FONTS.indexOf(editor.view.previewFont) + 1) % 3]!;
    runCommand(`view.previewFont.${next}`);
  });

  // Fade out while the pointer is over the box, so the pixels under it stay visible.
  const onPointerMove = (event: PointerEvent): void => {
    const rect = box.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    box.classList.toggle('is-faded', inside);
  };
  const onPointerLeave = (): void => box.classList.remove('is-faded');
  area.addEventListener('pointermove', onPointerMove);
  area.addEventListener('pointerleave', onPointerLeave);
  disposers.push(() => {
    area.removeEventListener('pointermove', onPointerMove);
    area.removeEventListener('pointerleave', onPointerLeave);
  });

  const sync = (): void => {
    const { charPreview, previewFont } = editor.view;
    box.hidden = !charPreview;
    if (!charPreview) return;
    char.textContent = previewLabel(editor.glyph);
    char.dataset.font = previewFont;
    code.textContent = formatCodepoint(editor.glyph);
    fontButton.textContent = t(`charPreview.font.${previewFont}` as MessageKey);
  };
  disposers.push(editor.subscribe(sync));
  sync();
  return box;
}

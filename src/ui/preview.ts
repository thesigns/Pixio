import { formatCodepoint } from '../core/font';
import { DEFAULT_PREVIEW_TEXT, type TextLayout, glyphAt, layoutText } from '../core/textLayout';
import { glyphLabel } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import { t } from '../i18n';
import { h } from './dom';
import { checkboxField } from './form';
import { DARK_PALETTE, type PaintedText, paintLayout } from './textPainter';

export const PREVIEW_SCALES = [1, 2, 3, 4, 8] as const;
const STORAGE_KEY = 'pixio.preview';

interface PreviewSettings {
  text: string;
  scale: number;
  advances: boolean;
}

function loadSettings(): PreviewSettings {
  const defaults: PreviewSettings = { text: DEFAULT_PREVIEW_TEXT, scale: 3, advances: false };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const value = JSON.parse(raw) as Partial<PreviewSettings>;
    return {
      text: typeof value.text === 'string' ? value.text : defaults.text,
      scale: PREVIEW_SCALES.includes(value.scale as never) ? value.scale! : defaults.scale,
      advances: typeof value.advances === 'boolean' ? value.advances : defaults.advances,
    };
  } catch {
    return defaults;
  }
}

/**
 * Live text preview rendered straight from the model. Clicking a character opens
 * its glyph; occurrences of the current glyph are highlighted.
 */
export function createPreview(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const settings = loadSettings();
  const save = (): void => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage may be unavailable (private mode); the preview still works.
    }
  };

  const text = h('textarea', {
    class: 'input preview-text',
    spellcheck: false,
    'aria-label': t('preview.text'),
  });
  text.value = settings.text;

  const scale = h(
    'select',
    { class: 'input', 'aria-label': t('preview.scale') },
    ...PREVIEW_SCALES.map((s) => h('option', { value: String(s) }, `${s}×`)),
  );
  scale.value = String(settings.scale);
  const advances = checkboxField(t('preview.advances'), settings.advances);

  const canvas = h('canvas', { class: 'preview-canvas' });
  const scroll = h('div', { class: 'preview-scroll' }, canvas);

  let layout: TextLayout | null = null;
  let painted: PaintedText | null = null;
  let cell = 1;
  let frame = 0;

  const render = (): void => {
    frame = 0;
    const dpr = window.devicePixelRatio || 1;
    cell = Math.max(1, Math.round(settings.scale * dpr));
    layout = layoutText(editor.store.font, settings.text);
    painted = paintLayout(canvas, layout, {
      cell,
      palette: DARK_PALETTE,
      showAdvances: settings.advances,
      highlight: editor.glyph,
    });
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(render);
  };

  /** The placed glyph under a pointer event, if any. */
  const hit = (event: MouseEvent) => {
    if (!layout || !painted) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const px = Math.floor(((event.clientX - rect.left) * scaleX) / cell);
    const py = Math.floor(((event.clientY - rect.top) * scaleX) / cell);
    const line = Math.floor((py - painted.originY) / layout.lineHeight);
    return glyphAt(layout, px - painted.originX, line);
  };

  canvas.addEventListener('mousemove', (event) => {
    const item = hit(event);
    canvas.style.cursor = item?.glyph ? 'pointer' : '';
    canvas.title = item
      ? `${glyphLabel(item.codepoint)}  ${formatCodepoint(item.codepoint)}${item.glyph ? '' : `  (${t('preview.missing')})`}`
      : '';
  });
  canvas.addEventListener('click', (event) => {
    const item = hit(event);
    if (item?.glyph) editor.selectGlyph(item.codepoint);
  });

  text.addEventListener('input', () => {
    settings.text = text.value;
    save();
    schedule();
  });
  scale.addEventListener('change', () => {
    settings.scale = Number(scale.value);
    save();
    schedule();
  });
  advances.input.addEventListener('change', () => {
    settings.advances = advances.input.checked;
    save();
    schedule();
  });

  // Every document change (live strokes included) and glyph selection re-renders.
  disposers.push(editor.store.subscribe(schedule), editor.subscribe(schedule));
  disposers.push(() => cancelAnimationFrame(frame));
  const dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  dprQuery.addEventListener('change', schedule);
  disposers.push(() => dprQuery.removeEventListener('change', schedule));
  render();

  return h(
    'section',
    { class: 'panel preview', 'aria-label': t('panel.preview') },
    h('header', { class: 'panel-title' }, t('panel.preview')),
    h(
      'div',
      { class: 'preview-body' },
      h(
        'div',
        { class: 'preview-controls' },
        text,
        h('div', { class: 'preview-options' }, scale, advances.row),
      ),
      scroll,
    ),
  );
}

import { type Font, formatCodepoint } from '../core/font';
import { DEFAULT_PREVIEW_TEXT, type TextLayout, glyphAt, layoutText } from '../core/textLayout';
import { glyphLabel } from '../editor/canvas';
import type { Editor } from '../editor/editor';
import {
  type LoadedTestFont,
  fontLoadError,
  loadTestFont,
  unloadTestFont,
} from '../export/fontTest';
import { buildTtf } from '../export/ttf';
import { t } from '../i18n';
import { h } from './dom';
import { checkboxField } from './form';
import { DARK_PALETTE, type PaintedText, paintLayout } from './textPainter';

export const PREVIEW_SCALES = [1, 2, 3, 4, 8] as const;
const STORAGE_KEY = 'pixio.preview';

type PreviewMode = 'model' | 'font';

interface PreviewSettings {
  text: string;
  scale: number;
  advances: boolean;
  /** Model render, or the exported TTF rendered as real text (font test). */
  mode: PreviewMode;
}

/** Delay before rebuilding the test font after an edit. */
const FONT_TEST_DELAY = 300;

function loadSettings(): PreviewSettings {
  const defaults: PreviewSettings = {
    text: DEFAULT_PREVIEW_TEXT,
    scale: 3,
    advances: false,
    mode: 'model',
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const value = JSON.parse(raw) as Partial<PreviewSettings>;
    return {
      text: typeof value.text === 'string' ? value.text : defaults.text,
      scale: PREVIEW_SCALES.includes(value.scale as never) ? value.scale! : defaults.scale,
      advances: typeof value.advances === 'boolean' ? value.advances : defaults.advances,
      mode: value.mode === 'font' ? 'font' : 'model',
    };
  } catch {
    return defaults;
  }
}

function saveSettings(settings: PreviewSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode); the preview still works.
  }
}

// The panel is rebuilt with the shell (language change), so outside callers
// such as the automation API reach it through this module, not a panel instance.
const textListeners = new Set<(text: string) => void>();

/** The preview panel's sample text. */
export function getPreviewText(): string {
  return loadSettings().text;
}

/** Replaces the preview panel's sample text, as if typed, and remembers it. */
export function setPreviewText(text: string): void {
  saveSettings({ ...loadSettings(), text });
  for (const listener of textListeners) listener(text);
}

/**
 * Live text preview rendered straight from the model. Clicking a character opens
 * its glyph; occurrences of the current glyph are highlighted.
 */
export function createPreview(editor: Editor, disposers: (() => void)[]): HTMLElement {
  const settings = loadSettings();
  const save = (): void => saveSettings(settings);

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

  const mode = h(
    'select',
    { class: 'input', 'aria-label': t('preview.mode') },
    h('option', { value: 'model' }, t('preview.mode.model')),
    h('option', { value: 'font' }, t('preview.mode.font')),
  );
  mode.value = settings.mode;
  mode.title = t('preview.mode.hint');

  const canvas = h('canvas', { class: 'preview-canvas' });
  const fontText = h('div', { class: 'preview-font' });
  const status = h('div', { class: 'preview-status' });
  const empty = h('p', { class: 'preview-empty' }, t('preview.empty'));
  const scroll = h('div', { class: 'preview-scroll' }, canvas, fontText, empty);

  let layout: TextLayout | null = null;
  let painted: PaintedText | null = null;
  let cell = 1;
  let frame = 0;

  // --- Font test: the exported TTF loaded through the browser ---
  let testFont: LoadedTestFont | null = null;
  let fontTimer = 0;
  let fontBuild = 0;
  let fontFont: Font | null = null;

  const showFontText = (): void => {
    const size = editor.store.font.metrics.cellHeight * settings.scale;
    fontText.textContent = settings.text;
    fontText.style.fontSize = `${size}px`;
    fontText.style.lineHeight = `${size}px`;
    fontText.style.padding = `${2 * settings.scale}px`;
  };

  const rebuildFont = async (): Promise<void> => {
    fontTimer = 0;
    const font = editor.store.font;
    if (font === fontFont) return;
    fontFont = font;
    const build = ++fontBuild;
    try {
      const bytes = buildTtf(font);
      const loaded = await loadTestFont(bytes);
      if (build !== fontBuild) {
        unloadTestFont(loaded); // a newer build superseded this one
        return;
      }
      unloadTestFont(testFont);
      testFont = loaded;
      fontText.style.fontFamily = `"${loaded.family}", monospace`;
      status.textContent = t('preview.fontStatus', { size: (bytes.length / 1024).toFixed(1) });
      status.classList.remove('is-error');
    } catch (error) {
      if (build !== fontBuild) return;
      status.textContent = t('preview.fontError', { detail: fontLoadError(error) });
      status.classList.add('is-error');
    }
    showFontText();
  };

  const scheduleFont = (delay: number): void => {
    clearTimeout(fontTimer);
    fontTimer = window.setTimeout(() => void rebuildFont(), delay);
  };

  const applyMode = (): void => {
    const font = settings.mode === 'font';
    canvas.hidden = font;
    fontText.hidden = !font;
    status.hidden = !font;
    advances.input.disabled = font;
    if (font) {
      showFontText();
      scheduleFont(0);
    }
  };

  const render = (): void => {
    frame = 0;
    empty.hidden = settings.text.trim() !== '';
    if (settings.mode === 'font') {
      showFontText();
      return;
    }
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
  const onExternalText = (value: string): void => {
    settings.text = value;
    text.value = value;
    schedule();
  };
  textListeners.add(onExternalText);
  disposers.push(() => textListeners.delete(onExternalText));
  scale.addEventListener('change', () => {
    settings.scale = Number(scale.value);
    save();
    schedule();
  });
  mode.addEventListener('change', () => {
    settings.mode = mode.value === 'font' ? 'font' : 'model';
    save();
    applyMode();
    schedule();
  });
  advances.input.addEventListener('change', () => {
    settings.advances = advances.input.checked;
    save();
    schedule();
  });

  // Every document change (live strokes included) and glyph selection re-renders.
  disposers.push(
    editor.store.subscribe((change) => {
      schedule();
      // The test font is rebuilt after committed changes only, not mid-stroke.
      if (settings.mode === 'font' && change.reason !== 'preview') scheduleFont(FONT_TEST_DELAY);
    }),
    editor.subscribe(schedule),
  );
  disposers.push(() => {
    cancelAnimationFrame(frame);
    clearTimeout(fontTimer);
    fontBuild++;
    unloadTestFont(testFont);
  });
  const dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  dprQuery.addEventListener('change', schedule);
  disposers.push(() => dprQuery.removeEventListener('change', schedule));
  applyMode();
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
        h('div', { class: 'preview-options' }, mode, scale, advances.row),
        status,
      ),
      scroll,
    ),
  );
}

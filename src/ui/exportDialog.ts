import { validateFont } from '../core/validate';
import type { Editor } from '../editor/editor';
import {
  FONT_FORMATS,
  FORMAT_INFO,
  type FontFile,
  type FontFormat,
  buildFontFiles,
  cssSnippet,
} from '../export';
import { postScriptName } from '../export/ttf';
import { type MessageKey, t } from '../i18n';
import { openDialog } from './dialog';
import { h } from './dom';
import { type FileType, pickSaveTarget, saveBinaryFiles } from './fileIO';
import { checkboxField } from './form';
import { issueList } from './helpDialogs';
import { showToast } from './toast';

const STORAGE_KEY = 'pixio.export';
const DEFAULT_FORMATS: readonly FontFormat[] = ['woff2', 'ttf'];

function loadFormats(): Set<FontFormat> {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
    if (Array.isArray(value)) {
      const formats = value.filter((f): f is FontFormat => FONT_FORMATS.includes(f as FontFormat));
      if (formats.length > 0) return new Set(formats);
    }
  } catch {
    // Fall back to the defaults.
  }
  return new Set(DEFAULT_FORMATS);
}

function saveFormats(formats: Set<FontFormat>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...formats]));
  } catch {
    // Not critical.
  }
}

const fileType = (format: FontFormat): FileType => ({
  description: FORMAT_INFO[format].label,
  mime: FORMAT_INFO[format].mime,
  extension: `.${FORMAT_INFO[format].extension}`,
});

const formatSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

/** Export dialog: formats, validation, then the written files and a CSS snippet. */
export function exportDialog(editor: Editor): void {
  const font = editor.store.font;
  const issues = validateFont(font);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');
  const baseName = postScriptName(font.meta);
  const formats = loadFormats();

  const checkboxes = FONT_FORMATS.map((format) => {
    const field = checkboxField(
      FORMAT_INFO[format].label,
      formats.has(format),
      `${baseName}.${FORMAT_INFO[format].extension} · ${t(`export.hint.${format}` as MessageKey)}`,
    );
    return { format, field };
  });
  const status = h('p', { class: 'field-hint dialog-status' });

  let close = (): void => {};
  const validation: HTMLElement[] = [];
  if (errors.length > 0) {
    validation.push(h('p', { class: 'field-error' }, t('export.blocked')));
  }
  if (issues.length > 0) {
    validation.push(
      h(
        'h3',
        { class: 'form-section' },
        t('validate.summary', { errors: errors.length, warnings: warnings.length }),
      ),
      issueList(editor, issues, () => close()),
    );
  }

  const body = h(
    'div',
    { class: 'form' },
    h('h3', { class: 'form-section' }, t('export.formats')),
    ...checkboxes.map((c) => c.field.row),
    status,
    ...validation,
  );

  let busy = false;
  const dialog = openDialog({
    title: t('export.title'),
    ignoreBackdrop: true,
    body: h('div', { class: 'help-body' }, body),
    className: 'dialog-wide',
    buttons: [
      { label: t('dialog.cancel'), value: 'cancel' },
      { label: t('export.button'), value: 'export', kind: 'primary' },
    ],
    onButton: (value) => {
      if (value === 'export') void runExport();
      return value !== 'export';
    },
  });
  close = () => dialog.close(null);

  const selected = (): FontFormat[] =>
    checkboxes.filter((c) => c.field.input.checked).map((c) => c.format);
  const update = (): void => {
    const chosen = selected();
    dialog.setDisabled('export', busy || errors.length > 0 || chosen.length === 0);
    status.textContent = chosen.length === 0 ? t('export.noFormat') : '';
  };
  for (const { field } of checkboxes) field.input.addEventListener('change', update);
  update();

  async function runExport(): Promise<void> {
    if (busy) return;
    const chosen = selected();
    saveFormats(new Set(chosen));
    const planned = chosen.map((format) => ({
      name: `${baseName}.${FORMAT_INFO[format].extension}`,
      type: fileType(format),
    }));
    busy = true;
    update();
    try {
      // Ask where to save first: the pickers need the click's user activation.
      const target = await pickSaveTarget(planned);
      if (!target) return;
      status.textContent = t('export.building');
      const files = await buildFontFiles(font, chosen);
      const folder = await saveBinaryFiles(
        target,
        files.map((f) => ({ name: f.fileName, type: fileType(f.format), bytes: f.bytes })),
      );
      showResult(files, target.kind === 'download', folder);
    } catch (error) {
      status.textContent = t('export.failed', {
        detail: error instanceof Error ? error.message : String(error),
      });
      status.classList.add('field-error');
    } finally {
      busy = false;
      update();
    }
  }

  function showResult(files: FontFile[], downloaded: boolean, folder: string | null): void {
    const css = cssSnippet(font, files);
    const code = h('pre', { class: 'code' }, css);
    const copy = h('button', { class: 'btn btn-small', type: 'button' }, t('export.copyCss'));
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(css).then(
        () => showToast(t('export.copied')),
        () => showToast(t('export.copyFailed'), 'error'),
      );
    });
    const where = downloaded
      ? t('export.downloaded')
      : folder
        ? t('export.savedFolder', { folder })
        : t('export.saved');
    body.replaceChildren(
      h('p', {}, where),
      h(
        'ul',
        { class: 'export-files' },
        ...files.map((f) =>
          h(
            'li',
            {},
            h('code', {}, f.fileName),
            h('span', { class: 'field-hint' }, formatSize(f.bytes.length)),
          ),
        ),
      ),
      h('h3', { class: 'form-section' }, t('export.css')),
      code,
      h('div', { class: 'form-actions' }, copy),
      h(
        'p',
        { class: 'field-hint' },
        t('export.pixelPerfect', {
          size: font.metrics.cellHeight,
          double: font.metrics.cellHeight * 2,
        }),
      ),
    );
    // Only "Close" remains.
    const actions = dialog.element.querySelector('.dialog-actions');
    actions?.querySelector('button[value="cancel"]')?.remove();
    const exportButton = actions?.querySelector<HTMLButtonElement>('button[value="export"]');
    if (exportButton) {
      exportButton.replaceWith(
        Object.assign(
          h('button', { class: 'btn btn-primary', type: 'button' }, t('dialog.close')),
          {
            onclick: () => close(),
          },
        ),
      );
    }
    showToast(t('export.done', { file: files.map((f) => f.fileName).join(', ') }));
  }
}

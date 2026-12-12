import type { Font } from '../core/font';
import { validateFont } from '../core/validate';
import { buildTtf, postScriptName } from '../export/ttf';
import { type MessageKey, t } from '../i18n';
import { downloadBlob } from './fileIO';
import { showToast } from './toast';

/**
 * Downloads the font as TTF. A stop-gap until the export dialog (milestone 7)
 * adds WOFF/WOFF2, warnings and the CSS snippet.
 */
export function exportTtf(font: Font): void {
  const errors = validateFont(font).filter((issue) => issue.level === 'error');
  if (errors.length > 0) {
    showToast(errors.map((e) => t(`issue.${e.code}` as MessageKey)).join(' '), 'error');
    return;
  }
  try {
    const bytes = buildTtf(font);
    const fileName = `${postScriptName(font.meta)}.ttf`;
    downloadBlob(new Blob([bytes as BlobPart], { type: 'font/ttf' }), fileName);
    showToast(t('export.done', { file: fileName }));
  } catch (error) {
    showToast(
      t('export.failed', { detail: error instanceof Error ? error.message : String(error) }),
      'error',
    );
  }
}

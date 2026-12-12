import { t } from '../i18n';
import { h } from './dom';
import { showToast } from './toast';

const MIN_INTERVAL = 3000;
let lastShown = 0;

function describe(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
}

/** Reports uncaught errors and rejections in a toast (at most one every few seconds). */
export function installErrorHandlers(): void {
  const report = (reason: unknown): void => {
    const now = Date.now();
    if (now - lastShown < MIN_INTERVAL) return;
    lastShown = now;
    showToast(t('error.unexpected', { detail: describe(reason) }), 'error');
  };
  window.addEventListener('error', (event) => {
    // Resource load errors (e.g. images) have no error object and are not ours to report.
    if (event.error !== undefined) report(event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event) => report(event.reason));
}

/** Replaces the page with an error screen when the app cannot start. */
export function renderStartupError(root: HTMLElement, error: unknown): void {
  console.error('Pixio: failed to start', error);
  const reload = h('button', { class: 'btn btn-primary', type: 'button' }, t('error.reload'));
  reload.addEventListener('click', () => location.reload());
  root.replaceChildren(
    h(
      'div',
      { class: 'startup-error' },
      h('h1', {}, t('error.startTitle')),
      h('p', {}, t('error.startMessage')),
      h('pre', { class: 'code' }, describe(error)),
      reload,
    ),
  );
}

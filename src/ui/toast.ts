import { h } from './dom';

let container: HTMLElement | null = null;

function getContainer(): HTMLElement {
  if (!container || !container.isConnected) {
    container = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(container);
  }
  return container;
}

/** Shows a short, self-dismissing notification. */
export function showToast(message: string, kind: 'info' | 'error' = 'info', timeout = 4000): void {
  const toast = h('div', { class: `toast toast-${kind}` }, message);
  getContainer().append(toast);
  setTimeout(() => toast.remove(), kind === 'error' ? timeout * 2 : timeout);
}

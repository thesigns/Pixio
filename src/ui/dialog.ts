import { t } from '../i18n';
import { h } from './dom';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
}

/**
 * Modal confirmation built on <dialog>. Resolves true on confirm, false on
 * cancel, Escape or backdrop click. Cancel is focused by default (safe choice).
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = h(
      'button',
      { class: 'btn', type: 'button', value: 'cancel' },
      options.cancelLabel ?? t('dialog.cancel'),
    );
    const confirm = h(
      'button',
      {
        class: `btn ${options.danger ? 'btn-danger' : 'btn-primary'}`,
        type: 'button',
        value: 'confirm',
      },
      options.confirmLabel,
    );
    const dialog = h(
      'dialog',
      { class: 'dialog', 'aria-labelledby': 'dialog-title' },
      // Content lives in an inner box so a click on the dialog element itself means the backdrop.
      h(
        'div',
        { class: 'dialog-body' },
        h('h2', { class: 'dialog-title', id: 'dialog-title' }, options.title),
        h('p', { class: 'dialog-message' }, options.message),
        h('div', { class: 'dialog-actions' }, cancel, confirm),
      ),
    );

    const finish = (result: boolean): void => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false); // backdrop
    });

    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}

export function isModalOpen(): boolean {
  return document.querySelector('dialog[open]') !== null;
}

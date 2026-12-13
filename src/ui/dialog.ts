import { t } from '../i18n';
import { h } from './dom';

export interface DialogButton {
  label: string;
  value: string;
  kind?: 'primary' | 'danger';
}

export interface DialogOptions {
  title: string;
  body?: Node | string;
  buttons: DialogButton[];
  /** Button value used when Enter submits the form (default: the last button). */
  submitValue?: string;
  /**
   * Called when a button other than cancel is chosen; return false to keep the
   * dialog open (e.g. invalid input).
   */
  onButton?: (value: string) => boolean | void;
  /** Element to focus initially (default: the first input, else the first button). */
  focus?: HTMLElement;
  /** Prevent closing with Escape or a backdrop click. */
  persistent?: boolean;
  /**
   * Keep the dialog open on a backdrop click (Escape still cancels), for dialogs where work
   * such as a selection would be lost to a stray click.
   */
  ignoreBackdrop?: boolean;
  className?: string;
}

export interface OpenDialog {
  element: HTMLDialogElement;
  /** Resolves with the chosen button value, or null when cancelled. */
  result: Promise<string | null>;
  close: (value: string | null) => void;
  /** Enables or disables a button by value. */
  setDisabled: (value: string, disabled: boolean) => void;
}

/** Modal dialog on <dialog>: Enter submits, Escape and (unless ignored) a backdrop click cancel. */
export function openDialog(options: DialogOptions): OpenDialog {
  let resolveResult!: (value: string | null) => void;
  const result = new Promise<string | null>((resolve) => (resolveResult = resolve));

  const buttons = new Map<string, HTMLButtonElement>();
  const actions = h('div', { class: 'dialog-actions' });
  for (const button of options.buttons) {
    const el = h(
      'button',
      {
        class: `btn${button.kind ? ` btn-${button.kind}` : ''}`,
        type: 'button',
        value: button.value,
      },
      button.label,
    );
    el.addEventListener('click', () => choose(button.value));
    buttons.set(button.value, el);
    actions.append(el);
  }

  const form = h(
    'form',
    { class: 'dialog-body', novalidate: true },
    h('h2', { class: 'dialog-title' }, options.title),
    typeof options.body === 'string'
      ? h('p', { class: 'dialog-message' }, options.body)
      : (options.body ?? null),
    actions,
  );
  // Content lives in the form, so a click on the <dialog> element itself means the backdrop.
  const dialog = h('dialog', { class: `dialog ${options.className ?? ''}` }, form);

  let closed = false;
  const close = (value: string | null): void => {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    resolveResult(value);
  };

  function choose(value: string): void {
    if (buttons.get(value)?.disabled) return;
    if (value !== 'cancel' && options.onButton?.(value) === false) return;
    close(value === 'cancel' ? null : value);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const submit = options.submitValue ?? options.buttons[options.buttons.length - 1]?.value;
    if (submit) choose(submit);
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!options.persistent) close(null);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && !options.persistent && !options.ignoreBackdrop) close(null);
  });

  document.body.append(dialog);
  dialog.showModal();
  const focus =
    options.focus ??
    form.querySelector<HTMLElement>('input, select, textarea') ??
    actions.querySelector<HTMLElement>('button');
  focus?.focus();

  return {
    element: dialog,
    result,
    close,
    setDisabled: (value, disabled) => {
      const button = buttons.get(value);
      if (button) button.disabled = disabled;
    },
  };
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
}

/** Yes/no confirmation. Cancel is focused by default (the safe choice). */
export async function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const dialog = openDialog({
    title: options.title,
    body: options.message,
    buttons: [
      { label: options.cancelLabel ?? t('dialog.cancel'), value: 'cancel' },
      {
        label: options.confirmLabel,
        value: 'confirm',
        kind: options.danger ? 'danger' : 'primary',
      },
    ],
    submitValue: 'cancel',
  });
  dialog.element.querySelector<HTMLButtonElement>('button[value="cancel"]')?.focus();
  return (await dialog.result) === 'confirm';
}

export function isModalOpen(): boolean {
  return document.querySelector('dialog[open]') !== null;
}

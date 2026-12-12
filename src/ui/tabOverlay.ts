import type { TabLock } from '../storage/tabLock';
import { onLocaleChange, t } from '../i18n';
import { type OpenDialog, openDialog } from './dialog';

/**
 * Blocks the UI with a modal while another tab holds the editing lock.
 * The modal also disables shortcuts (they ignore input while a dialog is open).
 */
export function installTabOverlay(lock: TabLock): void {
  let dialog: OpenDialog | null = null;

  const show = (): void => {
    if (dialog) return;
    dialog = openDialog({
      title: t('tab.title'),
      body: t('tab.message'),
      buttons: [{ label: t('tab.takeOver'), value: 'take', kind: 'primary' }],
      persistent: true,
      onButton: () => {
        dialog?.setDisabled('take', true);
        void lock.takeOver().finally(() => dialog?.setDisabled('take', false));
        return false; // closes via the state change once the lock is ours
      },
    });
  };
  const hide = (): void => {
    dialog?.close(null);
    dialog = null;
  };
  const update = (): void => (lock.state === 'active' ? hide() : show());

  lock.subscribe(update);
  onLocaleChange(() => {
    hide();
    update();
  });
  update();
}

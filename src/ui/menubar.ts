import { t, type MessageKey } from '../i18n';
import { getCommand, isCommandEnabled, runCommand } from './commands';
import { h } from './dom';

export interface MenuDef {
  label: MessageKey;
  /** Command ids; '-' inserts a separator. */
  items: readonly string[];
}

/**
 * Desktop-style menu bar: click opens a menu, hovering other titles switches
 * menus while one is open, clicking outside or Escape closes it.
 * Keyboard: arrows move between menus and items, Enter/Space activates,
 * Home/End jump, Tab closes. Item state (enabled, checked) is read from
 * commands each time a menu opens.
 */
export function createMenuBar(menus: readonly MenuDef[]): HTMLElement {
  const bar = h('div', { class: 'menubar', role: 'menubar' });
  const triggers: HTMLButtonElement[] = [];
  let openIndex: number | null = null;
  let popup: HTMLElement | null = null;

  const onOutsidePointer = (event: PointerEvent): void => {
    if (!bar.contains(event.target as Node)) close(false);
  };
  const onWindowBlur = (): void => close(false);

  function focusTrigger(index: number): void {
    triggers.forEach((trigger, i) => (trigger.tabIndex = i === index ? 0 : -1));
    triggers[index]?.focus();
  }

  function enabledItems(): HTMLButtonElement[] {
    if (!popup) return [];
    return [...popup.querySelectorAll<HTMLButtonElement>('.menu-item:not([aria-disabled])')];
  }

  function close(returnFocus: boolean): void {
    if (openIndex === null) return;
    const index = openIndex;
    popup?.remove();
    popup = null;
    openIndex = null;
    for (const trigger of triggers) trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    window.removeEventListener('blur', onWindowBlur);
    if (returnFocus) focusTrigger(index);
  }

  function open(index: number, focus: 'first' | 'last' | 'none'): void {
    const menu = menus[index];
    const trigger = triggers[index];
    if (!menu || !trigger) return;
    close(false);

    const list = h('div', { class: 'menu-popup', role: 'menu', 'aria-label': t(menu.label) });
    for (const id of menu.items) {
      if (id === '-') {
        list.append(h('div', { class: 'menu-separator', role: 'separator' }));
        continue;
      }
      const command = getCommand(id);
      const enabled = isCommandEnabled(command);
      const checked = command.isChecked?.();
      const item = h(
        'button',
        {
          class: 'menu-item',
          type: 'button',
          role: checked === undefined ? 'menuitem' : 'menuitemcheckbox',
          'aria-checked': checked === undefined ? undefined : String(checked),
          'aria-disabled': enabled ? undefined : 'true',
          title: enabled ? undefined : t('common.comingSoon'),
          tabindex: -1,
          'data-command': id,
        },
        h('span', { class: 'menu-check', 'aria-hidden': 'true' }, checked ? '✓' : ''),
        h('span', { class: 'menu-label' }, t(command.label)),
        h('span', { class: 'menu-shortcut' }, command.shortcut ?? ''),
      );
      item.addEventListener('click', () => {
        if (!enabled) return;
        close(false);
        runCommand(id);
      });
      item.addEventListener('pointerenter', () => {
        if (enabled) item.focus({ preventScroll: true });
      });
      list.append(item);
    }

    list.style.left = `${trigger.offsetLeft}px`;
    bar.append(list);
    popup = list;
    openIndex = index;
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutsidePointer, true);
    window.addEventListener('blur', onWindowBlur);

    if (focus === 'none') {
      // Mouse-opened: focus the title so arrow keys work right away.
      // Programmatic focus after a pointer interaction shows no focus ring.
      focusTrigger(index);
      return;
    }
    const items = enabledItems();
    const target = focus === 'first' ? items[0] : items[items.length - 1];
    if (target) target.focus();
    else focusTrigger(index);
  }

  menus.forEach((menu, index) => {
    const trigger = h(
      'button',
      {
        class: 'menubar-trigger',
        type: 'button',
        role: 'menuitem',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        tabindex: index === 0 ? 0 : -1,
      },
      t(menu.label),
    );
    trigger.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault(); // focus is managed in open()
      if (openIndex === index) close(false);
      else open(index, 'none');
    });
    trigger.addEventListener('pointerenter', () => {
      if (openIndex !== null && openIndex !== index) open(index, 'none');
    });
    trigger.addEventListener('click', (event) => {
      // detail === 0 means keyboard activation (Enter/Space); mouse is handled on pointerdown.
      if (event.detail !== 0) return;
      if (openIndex === index) close(true);
      else open(index, 'first');
    });
    triggers.push(trigger);
    bar.append(trigger);
  });

  bar.addEventListener('keydown', (event) => {
    const active = document.activeElement;
    const triggerIndex = triggers.indexOf(active as HTMLButtonElement);
    const items = enabledItems();
    const itemIndex = items.indexOf(active as HTMLButtonElement);
    const count = triggers.length;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        const current = openIndex ?? triggerIndex;
        if (current < 0) return;
        const next = (current + (event.key === 'ArrowRight' ? 1 : -1) + count) % count;
        if (openIndex !== null) open(next, 'first');
        else focusTrigger(next);
        break;
      }
      case 'ArrowDown':
      case 'ArrowUp': {
        const down = event.key === 'ArrowDown';
        if (openIndex === null) {
          if (triggerIndex < 0) return;
          open(triggerIndex, down ? 'first' : 'last');
        } else if (items.length > 0) {
          const next =
            itemIndex < 0
              ? down
                ? 0
                : items.length - 1
              : (itemIndex + (down ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
        }
        break;
      }
      case 'Home':
      case 'End':
        if (openIndex === null || items.length === 0) return;
        items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
        break;
      case 'Escape':
        if (openIndex === null) return;
        close(true);
        break;
      case 'Tab':
        close(false);
        return; // let the browser move focus
      default:
        return;
    }
    event.preventDefault();
  });

  return bar;
}

import { describe, expect, it } from 'vitest';
import { APP_COMMANDS } from '../src/ui/appCommands';
import { APP_MENUS } from '../src/ui/appMenus';

describe('app menus', () => {
  const ids = new Set(APP_COMMANDS.map((command) => command.id));

  it('command ids are unique', () => {
    expect(ids.size).toBe(APP_COMMANDS.length);
  });

  it('every menu item refers to a registered command', () => {
    for (const menu of APP_MENUS) {
      for (const item of menu.items) {
        if (item !== '-') expect(ids.has(item), `${menu.label}: ${item}`).toBe(true);
      }
    }
  });

  it('menus do not start or end with a separator, nor repeat one', () => {
    for (const menu of APP_MENUS) {
      expect(menu.items[0], menu.label).not.toBe('-');
      expect(menu.items[menu.items.length - 1], menu.label).not.toBe('-');
      menu.items.forEach((item, i) => {
        if (item === '-') expect(menu.items[i + 1], menu.label).not.toBe('-');
      });
    }
  });

  it('shortcuts are not assigned twice', () => {
    const shortcuts = APP_COMMANDS.flatMap((command) =>
      command.shortcut ? [command.shortcut] : [],
    );
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
  });
});

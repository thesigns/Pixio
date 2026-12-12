import { describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import { createFont } from '../src/core/font';
import { DocumentStore } from '../src/core/store';
import { createEditorCommands } from '../src/editor/commands';
import { Editor } from '../src/editor/editor';
import { createAppCommands } from '../src/ui/appCommands';
import { APP_MENUS } from '../src/ui/appMenus';
import { createPanelCommands } from '../src/ui/panelCommands';
import { parseShortcut } from '../src/ui/shortcuts';

const store = new DocumentStore(createFont());
const fakeApp = {
  store,
  open: async () => {},
  save: async () => {},
} as unknown as App;
const editor = new Editor(store, null);
const commands = [
  ...createAppCommands(fakeApp),
  ...createEditorCommands(editor),
  ...createPanelCommands(fakeApp, editor),
];

describe('app menus', () => {
  const ids = new Set(commands.map((command) => command.id));

  it('command ids are unique', () => {
    expect(ids.size).toBe(commands.length);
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

  it('no two commands share a shortcut', () => {
    const keys = commands.flatMap((command) =>
      [command.shortcut, ...(command.altShortcuts ?? [])]
        .filter((s): s is string => s !== undefined)
        .map((s) => JSON.stringify(parseShortcut(s))),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('no shortcut uses Ctrl+Alt (AltGr on many layouts)', () => {
    for (const command of commands) {
      for (const s of [command.shortcut, ...(command.altShortcuts ?? [])]) {
        if (!s) continue;
        const parsed = parseShortcut(s);
        expect(parsed.ctrl && parsed.alt, `${command.id}: ${s}`).toBe(false);
      }
    }
  });
});

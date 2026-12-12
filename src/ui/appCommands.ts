import type { App } from '../app';
import { getLocale, setLocale } from '../i18n';
import type { Command } from './commands';

/**
 * App-level commands (file, undo/redo, font, language, help). Editor commands live in
 * editor/commands.ts. Commands without `run` are placeholders until their milestone lands.
 * Shortcut rules: avoid Ctrl+Alt (AltGr on Polish and other layouts) and
 * browser-reserved combos (Ctrl+N, Ctrl+T, Ctrl+W, Ctrl+Tab).
 */
export function createAppCommands(app: App): Command[] {
  const { store } = app;
  return [
    { id: 'file.new', label: 'cmd.file.new', shortcut: 'Alt+Shift+N' },
    {
      id: 'file.open',
      label: 'cmd.file.open',
      shortcut: 'Ctrl+O',
      global: true,
      run: () => void app.open(),
    },
    {
      id: 'file.save',
      label: 'cmd.file.save',
      shortcut: 'Ctrl+S',
      global: true,
      run: () => void app.save(),
    },
    {
      id: 'file.saveAs',
      label: 'cmd.file.saveAs',
      shortcut: 'Ctrl+Shift+S',
      global: true,
      run: () => void app.save(true),
    },
    { id: 'file.export', label: 'cmd.file.export', shortcut: 'Ctrl+Shift+E' },

    {
      id: 'edit.undo',
      label: 'cmd.edit.undo',
      shortcut: 'Ctrl+Z',
      run: () => void store.undo(),
      isEnabled: () => store.canUndo,
    },
    {
      id: 'edit.redo',
      label: 'cmd.edit.redo',
      shortcut: 'Ctrl+Y',
      altShortcuts: ['Ctrl+Shift+Z'],
      run: () => void store.redo(),
      isEnabled: () => store.canRedo,
    },

    { id: 'glyph.add', label: 'cmd.glyph.add' },
    { id: 'glyph.remove', label: 'cmd.glyph.remove' },

    { id: 'font.settings', label: 'cmd.font.settings' },
    { id: 'font.validate', label: 'cmd.font.validate' },

    {
      id: 'view.language.en',
      label: 'lang.en',
      run: () => setLocale('en'),
      isChecked: () => getLocale() === 'en',
    },
    {
      id: 'view.language.pl',
      label: 'lang.pl',
      run: () => setLocale('pl'),
      isChecked: () => getLocale() === 'pl',
    },

    { id: 'help.shortcuts', label: 'cmd.help.shortcuts' },
    { id: 'help.api', label: 'cmd.help.api' },
    { id: 'help.about', label: 'cmd.help.about' },
  ];
}

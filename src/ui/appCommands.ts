import type { App } from '../app';
import { getLocale, setLocale } from '../i18n';
import type { Command } from './commands';

/**
 * All commands of the app. Most are placeholders until their milestone lands.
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
    { id: 'edit.cut', label: 'cmd.edit.cut', shortcut: 'Ctrl+X' },
    { id: 'edit.copy', label: 'cmd.edit.copy', shortcut: 'Ctrl+C' },
    { id: 'edit.paste', label: 'cmd.edit.paste', shortcut: 'Ctrl+V' },
    { id: 'edit.delete', label: 'cmd.edit.delete', shortcut: 'Del' },
    { id: 'edit.selectAll', label: 'cmd.edit.selectAll', shortcut: 'Ctrl+A' },
    { id: 'edit.deselect', label: 'cmd.edit.deselect', shortcut: 'Ctrl+D' },

    { id: 'glyph.prev', label: 'cmd.glyph.prev', shortcut: ',' },
    { id: 'glyph.next', label: 'cmd.glyph.next', shortcut: '.' },
    { id: 'glyph.flipH', label: 'cmd.glyph.flipH', shortcut: 'Shift+H' },
    { id: 'glyph.flipV', label: 'cmd.glyph.flipV', shortcut: 'Shift+V' },
    { id: 'glyph.invert', label: 'cmd.glyph.invert', shortcut: 'Ctrl+I' },
    { id: 'glyph.clear', label: 'cmd.glyph.clear' },
    { id: 'glyph.trim', label: 'cmd.glyph.trim' },
    { id: 'glyph.add', label: 'cmd.glyph.add' },
    { id: 'glyph.remove', label: 'cmd.glyph.remove' },

    { id: 'font.settings', label: 'cmd.font.settings' },
    { id: 'font.validate', label: 'cmd.font.validate' },

    { id: 'tool.pencil', label: 'tool.pencil', shortcut: 'B' },
    { id: 'tool.eraser', label: 'tool.eraser', shortcut: 'E' },
    { id: 'tool.line', label: 'tool.line', shortcut: 'L' },
    { id: 'tool.rectangle', label: 'tool.rectangle', shortcut: 'U' },
    { id: 'tool.rectangleFilled', label: 'tool.rectangleFilled', shortcut: 'Shift+U' },
    { id: 'tool.fill', label: 'tool.fill', shortcut: 'G' },
    { id: 'tool.selection', label: 'tool.selection', shortcut: 'M' },

    { id: 'view.zoomIn', label: 'cmd.view.zoomIn', shortcut: '+' },
    { id: 'view.zoomOut', label: 'cmd.view.zoomOut', shortcut: '−' },
    { id: 'view.zoomFit', label: 'cmd.view.zoomFit', shortcut: '0' },
    { id: 'view.grid', label: 'cmd.view.grid', shortcut: '#' },
    { id: 'view.guides', label: 'cmd.view.guides' },
    { id: 'view.neighbors', label: 'cmd.view.neighbors' },
    { id: 'view.reference', label: 'cmd.view.reference' },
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

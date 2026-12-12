import type { App } from '../app';
import { SPACE, removeGlyphs } from '../core/font';
import type { Editor } from '../editor/editor';
import type { Command } from './commands';
import { addGlyphsDialog, cellHeightDialog, fontSettingsDialog, newProjectDialog } from './dialogs';
import { applySafely } from './glyphPanel';
import { validateDialog } from './helpDialogs';

/** Commands backed by panels and dialogs: new project, glyph set and font settings. */
export function createPanelCommands(app: App, editor: Editor): Command[] {
  return [
    {
      id: 'file.new',
      label: 'cmd.file.new',
      shortcut: 'Alt+Shift+N',
      run: () => void newProjectDialog(app),
    },
    { id: 'glyph.add', label: 'cmd.glyph.add', run: () => void addGlyphsDialog(editor) },
    {
      id: 'glyph.remove',
      label: 'cmd.glyph.remove',
      run: () => {
        const codepoint = editor.glyph;
        applySafely(editor, 'glyph.remove', (font) => removeGlyphs(font, [codepoint]), codepoint);
      },
      isEnabled: () => editor.glyph !== SPACE,
    },
    {
      id: 'glyph.find',
      label: 'cmd.glyph.find',
      shortcut: 'Ctrl+F',
      run: () => {
        const search = document.querySelector<HTMLInputElement>('.glyph-search');
        search?.focus();
        search?.select();
      },
    },
    { id: 'font.validate', label: 'cmd.font.validate', run: () => validateDialog(editor) },
    { id: 'font.settings', label: 'cmd.font.settings', run: () => void fontSettingsDialog(editor) },
    {
      id: 'font.cellHeight',
      label: 'cmd.font.cellHeight',
      run: () => void cellHeightDialog(editor),
    },
  ];
}

/** English UI strings. This is the source of truth for message keys. */
export const en = {
  'app.name': 'Pixio',
  'app.tagline': 'Pixel font editor',

  'menu.file': 'File',
  'menu.edit': 'Edit',
  'menu.glyph': 'Glyph',
  'menu.font': 'Font',
  'menu.tools': 'Tools',
  'menu.view': 'View',
  'menu.help': 'Help',

  'cmd.file.new': 'New…',
  'cmd.file.open': 'Open…',
  'cmd.file.save': 'Save',
  'cmd.file.saveAs': 'Save as…',
  'cmd.file.export': 'Export…',

  'cmd.edit.undo': 'Undo',
  'cmd.edit.redo': 'Redo',
  'cmd.edit.cut': 'Cut',
  'cmd.edit.copy': 'Copy',
  'cmd.edit.paste': 'Paste',
  'cmd.edit.delete': 'Delete',
  'cmd.edit.selectAll': 'Select all',
  'cmd.edit.deselect': 'Deselect',

  'cmd.glyph.prev': 'Previous glyph',
  'cmd.glyph.next': 'Next glyph',
  'cmd.glyph.flipH': 'Flip horizontal',
  'cmd.glyph.flipV': 'Flip vertical',
  'cmd.glyph.invert': 'Invert',
  'cmd.glyph.clear': 'Clear',
  'cmd.glyph.trim': 'Trim width to content',
  'cmd.glyph.add': 'Add glyphs…',
  'cmd.glyph.remove': 'Remove glyph',

  'cmd.glyph.addColumnLeft': 'Add column on the left',
  'cmd.glyph.addColumnRight': 'Add column on the right',
  'cmd.glyph.removeColumnLeft': 'Remove column on the left',
  'cmd.glyph.removeColumnRight': 'Remove column on the right',
  'cmd.glyph.shift': 'Shift glyph content',
  'cmd.selection.nudge': 'Move selection',
  'cmd.view.setReference': 'Use current glyph as reference',
  'canvas.label': 'Glyph editor canvas',

  'cmd.font.settings': 'Font settings…',
  'cmd.font.validate': 'Validate',

  'cmd.view.zoomIn': 'Zoom in',
  'cmd.view.zoomOut': 'Zoom out',
  'cmd.view.zoomFit': 'Fit to view',
  'cmd.view.grid': 'Pixel grid',
  'cmd.view.guides': 'Guides',
  'cmd.view.neighbors': 'Neighbor glyphs',
  'cmd.view.reference': 'Reference glyph',

  'cmd.help.shortcuts': 'Keyboard shortcuts',
  'cmd.help.api': 'Automation API',
  'cmd.help.about': 'About Pixio',

  'lang.en': 'English',
  'lang.pl': 'Polski',

  'tool.pencil': 'Pencil',
  'tool.eraser': 'Eraser',
  'tool.line': 'Line',
  'tool.rectangle': 'Rectangle',
  'tool.rectangleFilled': 'Filled rectangle',
  'tool.fill': 'Fill',
  'tool.selection': 'Selection',
  'tool.toolbar': 'Tools',

  'panel.glyphs': 'Glyphs',
  'panel.glyph': 'Glyph',
  'panel.font': 'Font',
  'panel.preview': 'Preview',

  'placeholder.glyphs': 'No glyphs yet.',
  'placeholder.canvas': 'Select a glyph to start drawing.',
  'placeholder.properties': 'No glyph selected.',
  'placeholder.font': 'No font loaded.',
  'placeholder.preview': 'The preview will appear here.',

  'project.unsaved': 'Unsaved changes',

  'dialog.cancel': 'Cancel',
  'confirm.discard.title': 'Discard unsaved changes?',
  'confirm.discard.message':
    'The current project has changes that were not saved to a file. Opening another project will replace it.',
  'confirm.discard.confirm': 'Discard and open',

  'toast.saved': 'Saved {name}',
  'toast.opened': 'Opened {name}',
  'error.open': 'Could not open {name}.',
  'error.save': 'Could not save the file.',
  'error.file.invalidJson': 'The file is not valid JSON.',
  'error.file.notPixio': 'This is not a Pixio project file.',
  'error.file.unsupportedVersion': 'This project was made with a newer version of Pixio.',
  'error.file.invalidData': 'The project file is damaged: {detail}',

  'common.comingSoon': 'Coming soon',
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

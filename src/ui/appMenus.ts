import type { MenuDef } from './menubar';

/** Menu bar layout. Items are command ids; '-' is a separator. */
export const APP_MENUS: readonly MenuDef[] = [
  {
    label: 'menu.file',
    items: ['file.new', 'file.open', '-', 'file.save', 'file.saveAs', '-', 'file.export'],
  },
  {
    label: 'menu.edit',
    items: [
      'edit.undo',
      'edit.redo',
      '-',
      'edit.cut',
      'edit.copy',
      'edit.paste',
      'edit.delete',
      '-',
      'edit.selectAll',
      'edit.deselect',
    ],
  },
  {
    label: 'menu.glyph',
    items: [
      'glyph.find',
      'glyph.prev',
      'glyph.next',
      '-',
      'glyph.flipH',
      'glyph.flipV',
      'glyph.invert',
      'glyph.clear',
      'glyph.trim',
      '-',
      'glyph.addColumnLeft',
      'glyph.addColumnRight',
      'glyph.removeColumnLeft',
      'glyph.removeColumnRight',
      '-',
      'glyph.add',
      'glyph.unicodeMap',
      'glyph.remove',
    ],
  },
  {
    label: 'menu.font',
    items: ['font.settings', 'font.cellHeight', '-', 'font.validate'],
  },
  {
    label: 'menu.tools',
    items: [
      'tool.pencil',
      'tool.eraser',
      'tool.line',
      'tool.rectangle',
      'tool.rectangleFilled',
      'tool.fill',
      'tool.selection',
    ],
  },
  {
    label: 'menu.view',
    items: [
      'view.zoomIn',
      'view.zoomOut',
      'view.zoomFit',
      '-',
      'view.grid',
      'view.guides',
      'view.neighbors',
      'view.reference',
      'view.setReference',
      '-',
      'view.language.en',
      'view.language.pl',
    ],
  },
  {
    label: 'menu.help',
    items: ['help.shortcuts', 'help.api', '-', 'help.about'],
  },
];

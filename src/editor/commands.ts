import {
  type Bitmap,
  clearBitmap,
  flipHorizontal,
  flipVertical,
  invertBitmap,
  isEmpty,
  shiftBitmap,
} from '../core/bitmap';
import { setGlyph } from '../core/font';
import { maxGlyphWidth, resizeGlyphColumns, setGlyphBitmap, trimGlyph } from '../core/glyphOps';
import type { MessageKey } from '../i18n';
import type { Command } from '../ui/commands';
import { type Editor, PREVIEW_FONTS, type ToolId, type ViewOptions } from './editor';
import {
  copy,
  cut,
  deleteSelection,
  deselect,
  flipSelectionH,
  flipSelectionV,
  invertSelection,
  nudgeSelection,
  paste,
  selectAll,
} from './selection';

/** Commands provided by the glyph editor: edit, glyph, tools and view. */
export function createEditorCommands(editor: Editor): Command[] {
  const { store } = editor;
  const hasGlyph = (): boolean => editor.currentGlyph() !== undefined;
  const hasSelection = (): boolean => editor.selection !== null;

  /** Whole-glyph bitmap operation as one undo step; a no-op change records nothing. */
  const glyphOp = (id: string, fn: (bitmap: Bitmap) => Bitmap) => (): void => {
    const glyph = editor.currentGlyph();
    if (!glyph) return;
    store.apply(id, (font) => setGlyphBitmap(font, editor.glyph, fn(glyph.bitmap)), editor.glyph);
  };

  const columns = (id: string, side: 'left' | 'right', delta: 1 | -1): Command => ({
    id,
    label: `cmd.${id}` as MessageKey,
    run: () => {
      const glyph = editor.currentGlyph();
      if (!glyph) return;
      store.apply(
        id,
        (font) => setGlyph(font, resizeGlyphColumns(glyph, side, delta)),
        editor.glyph,
      );
    },
    isEnabled: () => {
      const glyph = editor.currentGlyph();
      if (!glyph) return false;
      return delta > 0 ? glyph.bitmap.width < maxGlyphWidth(glyph) : glyph.bitmap.width > 0;
    },
  });

  const tool = (id: ToolId, label: MessageKey, shortcut: string): Command => ({
    id: `tool.${id}`,
    label,
    shortcut,
    run: () => editor.setTool(id),
    isChecked: () => editor.tool === id,
  });

  const toggle = (
    id: string,
    key: 'grid' | 'guides' | 'neighbors' | 'reference' | 'charPreview',
    shortcut?: string,
  ): Command => ({
    id,
    label: `cmd.${id}` as MessageKey,
    ...(shortcut && { shortcut }),
    run: () => editor.setView({ [key]: !editor.view[key] } as Partial<ViewOptions>),
    isChecked: () => editor.view[key],
    ...(key === 'reference' && { isEnabled: () => editor.view.referenceGlyph !== null }),
  });

  const nudge = (id: string, key: string, dx: number, dy: number): Command => ({
    id,
    label: 'cmd.selection.nudge',
    shortcut: key,
    run: () => nudgeSelection(editor, dx, dy),
    isEnabled: hasSelection,
  });

  const shift = (id: string, key: string, dx: number, dy: number): Command => ({
    id,
    label: 'cmd.glyph.shift',
    shortcut: key,
    run: glyphOp('glyph.shift', (b) => shiftBitmap(b, dx, dy)),
    isEnabled: hasGlyph,
  });

  return [
    // Edit
    {
      id: 'edit.cut',
      label: 'cmd.edit.cut',
      shortcut: 'Ctrl+X',
      run: () => cut(editor),
      isEnabled: hasSelection,
    },
    {
      id: 'edit.copy',
      label: 'cmd.edit.copy',
      shortcut: 'Ctrl+C',
      run: () => copy(editor),
      isEnabled: hasGlyph,
    },
    {
      id: 'edit.paste',
      label: 'cmd.edit.paste',
      shortcut: 'Ctrl+V',
      run: () => paste(editor),
      isEnabled: () => editor.clipboard !== null && hasGlyph(),
    },
    {
      id: 'edit.delete',
      label: 'cmd.edit.delete',
      shortcut: 'Del',
      altShortcuts: ['Backspace'],
      run: () => deleteSelection(editor),
      isEnabled: hasSelection,
    },
    {
      id: 'edit.selectAll',
      label: 'cmd.edit.selectAll',
      shortcut: 'Ctrl+A',
      run: () => {
        editor.setTool('selection');
        selectAll(editor);
      },
      isEnabled: () => (editor.currentGlyph()?.bitmap.width ?? 0) > 0,
    },
    {
      id: 'edit.deselect',
      label: 'cmd.edit.deselect',
      shortcut: 'Ctrl+D',
      altShortcuts: ['Escape'],
      run: () => deselect(editor),
      isEnabled: hasSelection,
    },
    nudge('selection.nudgeLeft', 'ArrowLeft', -1, 0),
    nudge('selection.nudgeRight', 'ArrowRight', 1, 0),
    nudge('selection.nudgeUp', 'ArrowUp', 0, -1),
    nudge('selection.nudgeDown', 'ArrowDown', 0, 1),

    // Glyph
    { id: 'glyph.prev', label: 'cmd.glyph.prev', shortcut: ',', run: () => editor.stepGlyph(-1) },
    { id: 'glyph.next', label: 'cmd.glyph.next', shortcut: '.', run: () => editor.stepGlyph(1) },
    {
      id: 'glyph.flipH',
      label: 'cmd.glyph.flipH',
      shortcut: 'Shift+H',
      run: () =>
        editor.selection ? flipSelectionH(editor) : glyphOp('glyph.flipH', flipHorizontal)(),
      isEnabled: hasGlyph,
    },
    {
      id: 'glyph.flipV',
      label: 'cmd.glyph.flipV',
      shortcut: 'Shift+V',
      run: () =>
        editor.selection ? flipSelectionV(editor) : glyphOp('glyph.flipV', flipVertical)(),
      isEnabled: hasGlyph,
    },
    {
      id: 'glyph.invert',
      label: 'cmd.glyph.invert',
      shortcut: 'Ctrl+I',
      run: () =>
        editor.selection ? invertSelection(editor) : glyphOp('glyph.invert', invertBitmap)(),
      isEnabled: hasGlyph,
    },
    {
      id: 'glyph.clear',
      label: 'cmd.glyph.clear',
      run: () =>
        editor.selection ? deleteSelection(editor) : glyphOp('glyph.clear', clearBitmap)(),
      isEnabled: () => {
        const glyph = editor.currentGlyph();
        return !!glyph && (hasSelection() || !isEmpty(glyph.bitmap));
      },
    },
    {
      id: 'glyph.trim',
      label: 'cmd.glyph.trim',
      run: () => {
        const glyph = editor.currentGlyph();
        if (glyph)
          store.apply('glyph.trim', (font) => setGlyph(font, trimGlyph(glyph)), editor.glyph);
      },
      isEnabled: hasGlyph,
    },
    columns('glyph.addColumnLeft', 'left', 1),
    columns('glyph.addColumnRight', 'right', 1),
    columns('glyph.removeColumnLeft', 'left', -1),
    columns('glyph.removeColumnRight', 'right', -1),
    shift('glyph.shiftLeft', 'Shift+ArrowLeft', -1, 0),
    shift('glyph.shiftRight', 'Shift+ArrowRight', 1, 0),
    shift('glyph.shiftUp', 'Shift+ArrowUp', 0, -1),
    shift('glyph.shiftDown', 'Shift+ArrowDown', 0, 1),

    // Tools
    tool('pencil', 'tool.pencil', 'B'),
    tool('eraser', 'tool.eraser', 'E'),
    tool('line', 'tool.line', 'L'),
    tool('rectangle', 'tool.rectangle', 'U'),
    tool('rectangleFilled', 'tool.rectangleFilled', 'Shift+U'),
    tool('fill', 'tool.fill', 'G'),
    tool('selection', 'tool.selection', 'M'),

    // View
    {
      id: 'view.zoomIn',
      label: 'cmd.view.zoomIn',
      shortcut: '+',
      altShortcuts: ['='],
      run: () => editor.zoomBy(1),
      isEnabled: () => editor.viewport !== null,
    },
    {
      id: 'view.zoomOut',
      label: 'cmd.view.zoomOut',
      shortcut: '−',
      run: () => editor.zoomBy(-1),
      isEnabled: () => editor.viewport !== null,
    },
    { id: 'view.zoomFit', label: 'cmd.view.zoomFit', shortcut: '0', run: () => editor.fit() },
    toggle('view.grid', 'grid', '#'),
    toggle('view.guides', 'guides'),
    toggle('view.neighbors', 'neighbors'),
    toggle('view.reference', 'reference'),
    {
      id: 'view.setReference',
      label: 'cmd.view.setReference',
      run: () => editor.setView({ referenceGlyph: editor.glyph, reference: true }),
      isEnabled: hasGlyph,
    },
    toggle('view.charPreview', 'charPreview'),
    ...PREVIEW_FONTS.map((font): Command => ({
      id: `view.previewFont.${font}`,
      label: `cmd.view.previewFont.${font}` as MessageKey,
      run: () => editor.setView({ previewFont: font }),
      isChecked: () => editor.view.previewFont === font,
    })),
  ];
}

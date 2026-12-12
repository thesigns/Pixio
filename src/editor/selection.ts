import {
  type Bitmap,
  extractRegion,
  flipHorizontal,
  flipVertical,
  invertBitmap,
  pasteRegion,
  rectPoints,
  withPixels,
} from '../core/bitmap';
import { setGlyph } from '../core/font';
import { setGlyphBitmap } from '../core/glyphOps';
import { type Editor, SELECTION_LABEL_PREFIX, type Selection } from './editor';

/**
 * Selection operations. Every document change made here uses a history label
 * starting with "selection." so the editor keeps the selection alive across it.
 */

const label = (name: string): string => `${SELECTION_LABEL_PREFIX}${name}`;

function clearRect(bitmap: Bitmap, sel: Selection): Bitmap {
  if (sel.width === 0 || sel.height === 0) return bitmap;
  return withPixels(
    bitmap,
    rectPoints(sel.x, sel.y, sel.x + sel.width - 1, sel.y + sel.height - 1, true),
    0,
  );
}

/** Lifts the selected pixels into a floating layer if they are not already. */
function lift(editor: Editor): Selection | null {
  const sel = editor.selection;
  const glyph = editor.currentGlyph();
  if (!sel || !glyph) return null;
  if (sel.float) return sel;
  const lifted: Selection = {
    ...sel,
    float: {
      bitmap: extractRegion(glyph.bitmap, sel.x, sel.y, sel.width, sel.height),
      base: clearRect(glyph.bitmap, sel),
    },
  };
  editor.selection = lifted;
  return lifted;
}

function composite(sel: Selection): Bitmap {
  if (!sel.float) throw new Error('Selection is not floating');
  return pasteRegion(sel.float.base, sel.float.bitmap, sel.x, sel.y, 'over');
}

/** Selects a rectangle (clamped to the glyph bitmap); an empty one clears the selection. */
export function selectRect(editor: Editor, x0: number, y0: number, x1: number, y1: number): void {
  const glyph = editor.currentGlyph();
  if (!glyph) return;
  const { width, height } = glyph.bitmap;
  const left = Math.max(0, Math.min(x0, x1));
  const top = Math.max(0, Math.min(y0, y1));
  const right = Math.min(width - 1, Math.max(x0, x1));
  const bottom = Math.min(height - 1, Math.max(y0, y1));
  editor.selection =
    right < left || bottom < top
      ? null
      : { x: left, y: top, width: right - left + 1, height: bottom - top + 1, float: null };
  editor.emit();
}

export function selectAll(editor: Editor): void {
  const glyph = editor.currentGlyph();
  if (!glyph || glyph.bitmap.width === 0) return;
  editor.selection = {
    x: 0,
    y: 0,
    width: glyph.bitmap.width,
    height: glyph.bitmap.height,
    float: null,
  };
  editor.emit();
}

/** Drops the selection. Floating pixels are already part of the document. */
export function deselect(editor: Editor): void {
  if (!editor.selection) return;
  editor.selection = null;
  editor.emit();
}

export function isInsideSelection(editor: Editor, x: number, y: number): boolean {
  const sel = editor.selection;
  return !!sel && x >= sel.x && y >= sel.y && x < sel.x + sel.width && y < sel.y + sel.height;
}

/** Moves the selection by (dx, dy) as one undo step (used for arrow keys). */
export function nudgeSelection(editor: Editor, dx: number, dy: number): void {
  const sel = lift(editor);
  if (!sel) return;
  editor.selection = { ...sel, x: sel.x + dx, y: sel.y + dy };
  const bitmap = composite(editor.selection);
  editor.store.apply(
    label('move'),
    (font) => setGlyphBitmap(font, editor.glyph, bitmap),
    editor.glyph,
  );
  editor.emit();
}

/** Starts dragging the selection; returns a function that moves it to an offset from the start. */
export function beginSelectionDrag(editor: Editor): ((dx: number, dy: number) => void) | null {
  const start = lift(editor);
  if (!start) return null;
  editor.store.begin(label('move'), editor.glyph);
  return (dx, dy) => {
    editor.selection = { ...start, x: start.x + dx, y: start.y + dy };
    const bitmap = composite(editor.selection);
    editor.store.update((font) => setGlyphBitmap(font, editor.glyph, bitmap));
    editor.emit();
  };
}

/** Applies a pixel transform to the selected region (lifting it first). */
function transformSelection(editor: Editor, name: string, fn: (bitmap: Bitmap) => Bitmap): void {
  const sel = lift(editor);
  if (!sel?.float) return;
  editor.selection = { ...sel, float: { ...sel.float, bitmap: fn(sel.float.bitmap) } };
  const bitmap = composite(editor.selection);
  editor.store.apply(
    label(name),
    (font) => setGlyphBitmap(font, editor.glyph, bitmap),
    editor.glyph,
  );
  editor.emit();
}

export const flipSelectionH = (editor: Editor): void =>
  transformSelection(editor, 'flipH', flipHorizontal);
export const flipSelectionV = (editor: Editor): void =>
  transformSelection(editor, 'flipV', flipVertical);
export const invertSelection = (editor: Editor): void =>
  transformSelection(editor, 'invert', invertBitmap);

/** Clears the selected pixels; the selection rectangle stays. */
export function deleteSelection(editor: Editor): void {
  const sel = editor.selection;
  const glyph = editor.currentGlyph();
  if (!sel || !glyph) return;
  const cleared = clearRect(sel.float ? sel.float.base : glyph.bitmap, sel);
  editor.selection = { ...sel, float: null };
  editor.store.apply(
    label('delete'),
    (font) => setGlyphBitmap(font, editor.glyph, cleared),
    editor.glyph,
  );
  editor.emit();
}

/** Copies the selection, or the whole glyph when nothing is selected. */
export function copy(editor: Editor): void {
  const glyph = editor.currentGlyph();
  if (!glyph) return;
  const sel = editor.selection;
  editor.clipboard = sel
    ? {
        kind: 'region',
        bitmap: sel.float
          ? sel.float.bitmap
          : extractRegion(glyph.bitmap, sel.x, sel.y, sel.width, sel.height),
        x: sel.x,
        y: sel.y,
      }
    : {
        kind: 'glyph',
        bitmap: glyph.bitmap,
        leftBearing: glyph.leftBearing,
        advanceAdjust: glyph.advanceAdjust,
      };
  editor.emit();
}

export function cut(editor: Editor): void {
  if (!editor.selection) return;
  copy(editor);
  deleteSelection(editor);
}

/**
 * Pastes the clipboard. A region becomes a floating selection at its original
 * position (switching to the selection tool); a whole glyph replaces the current
 * glyph's pixels, width and spacing.
 */
export function paste(editor: Editor): void {
  const clip = editor.clipboard;
  const glyph = editor.currentGlyph();
  if (!clip || !glyph) return;
  const cellHeight = editor.store.font.metrics.cellHeight;

  if (clip.kind === 'glyph') {
    if (clip.bitmap.height !== cellHeight) return; // copied before a cell height change
    editor.store.apply(
      label('pasteGlyph'),
      (font) =>
        setGlyph(font, {
          ...glyph,
          bitmap: clip.bitmap,
          leftBearing: clip.leftBearing,
          advanceAdjust: clip.advanceAdjust,
        }),
      editor.glyph,
    );
    editor.selection = null;
    editor.emit();
    return;
  }

  const base = editor.selection?.float ? composite(editor.selection) : glyph.bitmap;
  const x = Math.max(0, Math.min(clip.x, Math.max(0, glyph.bitmap.width - clip.bitmap.width)));
  const y = Math.max(0, Math.min(clip.y, Math.max(0, cellHeight - clip.bitmap.height)));
  editor.selection = {
    x,
    y,
    width: clip.bitmap.width,
    height: clip.bitmap.height,
    float: { bitmap: clip.bitmap, base },
  };
  const bitmap = composite(editor.selection);
  editor.tool = 'selection';
  editor.store.apply(
    label('paste'),
    (font) => setGlyphBitmap(font, editor.glyph, bitmap),
    editor.glyph,
  );
  editor.emit();
}

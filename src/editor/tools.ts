import {
  type Bitmap,
  type Point,
  floodFill,
  linePoints,
  rectPoints,
  withPixels,
} from '../core/bitmap';
import { setGlyphBitmap } from '../core/glyphOps';
import type { Editor, ToolId } from './editor';
import { beginSelectionDrag, deselect, isInsideSelection, selectRect } from './selection';

/** Pointer position in bitmap coordinates of the current glyph (may lie outside it). */
export interface ToolPointer {
  x: number;
  y: number;
  /** 0 = primary (draw), 2 = secondary (erase). */
  button: 0 | 2;
  shift: boolean;
}

export interface Tool {
  down(editor: Editor, p: ToolPointer): void;
  move(editor: Editor, p: ToolPointer): void;
  up(editor: Editor, p: ToolPointer): void;
  /** Aborts the gesture in progress (e.g. Escape), restoring the state before it. */
  cancel(editor: Editor): void;
  /** CSS cursor at a pointer position when no gesture is active. */
  cursor(editor: Editor, x: number, y: number): string;
}

function setBitmap(editor: Editor, bitmap: Bitmap): void {
  editor.store.update((font) => setGlyphBitmap(font, editor.glyph, bitmap));
}

function cancelTransaction(editor: Editor): void {
  if (editor.store.inTransaction) editor.store.cancel();
}

function commitTransaction(editor: Editor): void {
  if (editor.store.inTransaction) editor.store.commit();
}

/** Snaps the end point to the nearest 0°, 45° or 90° direction from the start. */
export function snapAngle(x0: number, y0: number, x1: number, y1: number): Point {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx > 2 * ady) return [x1, y0];
  if (ady > 2 * adx) return [x0, y1];
  const d = Math.max(adx, ady);
  return [x0 + Math.sign(dx) * d, y0 + Math.sign(dy) * d];
}

/** Pencil and eraser: freehand strokes, one undo step per stroke. */
function brush(eraser: boolean): Tool {
  let value: 0 | 1 = 1;
  let last: Point | null = null;

  const paint = (editor: Editor, points: Point[]): void => {
    const glyph = editor.currentGlyph();
    if (glyph) setBitmap(editor, withPixels(glyph.bitmap, points, value));
  };

  return {
    down(editor, p) {
      value = eraser || p.button === 2 ? 0 : 1;
      editor.store.begin(eraser ? 'erase' : 'draw', editor.glyph);
      const prev = editor.lastPoint;
      const fromLast = !eraser && p.shift && prev && prev.glyph === editor.glyph;
      paint(editor, fromLast ? linePoints(prev.x, prev.y, p.x, p.y) : [[p.x, p.y]]);
      last = [p.x, p.y];
    },
    move(editor, p) {
      if (!last) return;
      paint(editor, linePoints(last[0], last[1], p.x, p.y));
      last = [p.x, p.y];
    },
    up(editor, p) {
      if (!last) return;
      commitTransaction(editor);
      editor.lastPoint = { glyph: editor.glyph, x: p.x, y: p.y };
      last = null;
    },
    cancel(editor) {
      cancelTransaction(editor);
      last = null;
    },
    cursor: () => 'crosshair',
  };
}

/** Line and rectangle: drag from a start point; the shape is redrawn on the start bitmap. */
function shape(kind: 'line' | 'rect' | 'rectFilled'): Tool {
  let start: Point | null = null;
  let base: Bitmap | null = null;
  let value: 0 | 1 = 1;

  const draw = (editor: Editor, p: ToolPointer): void => {
    if (!start || !base) return;
    const [x0, y0] = start;
    let points: Point[];
    if (kind === 'line') {
      const [x1, y1] = p.shift ? snapAngle(x0, y0, p.x, p.y) : [p.x, p.y];
      points = linePoints(x0, y0, x1, y1);
    } else {
      points = rectPoints(x0, y0, p.x, p.y, kind === 'rectFilled');
    }
    setBitmap(editor, withPixels(base, points, value));
  };

  return {
    down(editor, p) {
      const glyph = editor.currentGlyph();
      if (!glyph) return;
      value = p.button === 2 ? 0 : 1;
      start = [p.x, p.y];
      base = glyph.bitmap;
      editor.store.begin(kind === 'line' ? 'line' : 'rectangle', editor.glyph);
      draw(editor, p);
    },
    move(editor, p) {
      draw(editor, p);
    },
    up(editor) {
      if (!start) return;
      commitTransaction(editor);
      start = null;
      base = null;
    },
    cancel(editor) {
      cancelTransaction(editor);
      start = null;
      base = null;
    },
    cursor: () => 'crosshair',
  };
}

const fill: Tool = {
  down(editor, p) {
    const glyph = editor.currentGlyph();
    if (!glyph) return;
    const bitmap = floodFill(glyph.bitmap, p.x, p.y, p.button === 2 ? 0 : 1);
    editor.store.apply('fill', (font) => setGlyphBitmap(font, editor.glyph, bitmap), editor.glyph);
  },
  move() {},
  up() {},
  cancel() {},
  cursor: () => 'crosshair',
};

/** Rectangular selection: drag to select, drag inside to move, click outside to deselect. */
function selectionTool(): Tool {
  let mode: 'none' | 'select' | 'move' = 'none';
  let anchor: Point = [0, 0];
  let moveTo: ((dx: number, dy: number) => void) | null = null;
  let dragged = false;

  return {
    down(editor, p) {
      anchor = [p.x, p.y];
      dragged = false;
      if (isInsideSelection(editor, p.x, p.y)) {
        moveTo = beginSelectionDrag(editor);
        mode = moveTo ? 'move' : 'none';
      } else {
        deselect(editor);
        mode = 'select';
      }
    },
    move(editor, p) {
      if (p.x !== anchor[0] || p.y !== anchor[1]) dragged = true;
      if (mode === 'move') moveTo?.(p.x - anchor[0], p.y - anchor[1]);
      else if (mode === 'select' && dragged) selectRect(editor, anchor[0], anchor[1], p.x, p.y);
    },
    up(editor) {
      // A plain click (no drag) leaves nothing selected: deselect already ran on down.
      if (mode === 'move') commitTransaction(editor);
      mode = 'none';
      moveTo = null;
    },
    cancel(editor) {
      if (mode === 'move') cancelTransaction(editor);
      mode = 'none';
      moveTo = null;
    },
    cursor: (editor, x, y) => (isInsideSelection(editor, x, y) ? 'move' : 'crosshair'),
  };
}

export function createTools(): Record<ToolId, Tool> {
  return {
    pencil: brush(false),
    eraser: brush(true),
    line: shape('line'),
    rectangle: shape('rect'),
    rectangleFilled: shape('rectFilled'),
    fill,
    selection: selectionTool(),
  };
}

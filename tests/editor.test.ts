import { describe, expect, it } from 'vitest';
import { bitmapFromRows, bitmapToRows } from '../src/core/bitmap';
import { createFont, getGlyph, setGlyph, type Font } from '../src/core/font';
import { maxGlyphWidth, resizeGlyphColumns, trimGlyph } from '../src/core/glyphOps';
import { DocumentStore } from '../src/core/store';
import { Editor } from '../src/editor/editor';
import {
  copy,
  cut,
  deleteSelection,
  deselect,
  flipSelectionH,
  nudgeSelection,
  paste,
  selectAll,
  selectRect,
} from '../src/editor/selection';
import { createTools, snapAngle } from '../src/editor/tools';
import { fitViewport, nextZoom, screenToCell, toDevice, zoomAt } from '../src/editor/viewport';

const A = 0x41;
const B = 0x42;

/** A 4-row font whose "A" is the given rows. */
function setup(rows: string[] = ['....', '.##.', '.##.', '....']) {
  let font: Font = createFont({
    metrics: { cellHeight: rows.length, baseline: 1, xHeight: 1, capHeight: 2 },
    codepoints: [A, B],
  });
  font = setGlyph(font, { ...getGlyph(font, A)!, bitmap: bitmapFromRows(rows) });
  const store = new DocumentStore(font);
  const editor = new Editor(store, null);
  editor.selectGlyph(A);
  return { store, editor, rows: () => bitmapToRows(editor.currentGlyph()!.bitmap) };
}

describe('glyphOps', () => {
  const glyph = getGlyph(setup().store.font, A)!;

  it('adds and removes columns on either side', () => {
    expect(bitmapToRows(resizeGlyphColumns(glyph, 'left', 1).bitmap)[1]).toBe('..##.');
    expect(bitmapToRows(resizeGlyphColumns(glyph, 'right', -2).bitmap)[1]).toBe('.#');
    expect(resizeGlyphColumns(glyph, 'left', -10).bitmap.width).toBe(0);
  });

  it('clamps to the maximum width', () => {
    const wide = { ...glyph, leftBearing: 250 };
    expect(maxGlyphWidth(wide)).toBe(5);
    expect(resizeGlyphColumns(wide, 'right', 10).bitmap.width).toBe(5);
  });

  it('trims and moves the bearing', () => {
    const trimmed = trimGlyph(glyph);
    expect(trimmed.bitmap.width).toBe(2);
    expect(trimmed.leftBearing).toBe(1);
  });
});

describe('viewport', () => {
  it('snaps device geometry to whole pixels', () => {
    expect(toDevice({ zoom: 5, panX: 10.4, panY: 3 }, 1.25)).toEqual({
      cell: 6,
      originX: 13,
      originY: 4,
    });
  });

  it('maps screen points to cells', () => {
    expect(screenToCell({ zoom: 10, panX: 100, panY: 50 }, 1, 125, 79)).toEqual({ gx: 2, gy: 2 });
    expect(screenToCell({ zoom: 10, panX: 100, panY: 50 }, 1, 95, 49)).toEqual({ gx: -1, gy: -1 });
  });

  it('steps through zoom levels with clamping', () => {
    expect(nextZoom(6, 1)).toBe(8);
    expect(nextZoom(7, -1)).toBe(6);
    expect(nextZoom(64, 1)).toBe(64);
    expect(nextZoom(2, -1)).toBe(2);
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const before = { zoom: 10, panX: 100, panY: 50 };
    const after = zoomAt(before, 20, 150, 90);
    expect((150 - after.panX) / after.zoom).toBeCloseTo((150 - before.panX) / before.zoom);
    expect((90 - after.panY) / after.zoom).toBeCloseTo((90 - before.panY) / before.zoom);
  });

  it('fits and centers the glyph area on a zoom level', () => {
    const vp = fitViewport(1000, 600, 0, 6, 12);
    expect(vp.zoom).toBe(32); // 0.7*600/12 = 35 -> 32
    expect(vp.panX + 3 * vp.zoom).toBe(500);
    expect(vp.panY + 6 * vp.zoom).toBe(300);
  });
});

describe('Editor state', () => {
  it('steps between glyphs', () => {
    const { editor } = setup();
    editor.stepGlyph(1);
    expect(editor.glyph).toBe(B);
    editor.stepGlyph(1); // wraps to space
    expect(editor.glyph).toBe(0x20);
  });

  it('follows undo to the glyph that changed', () => {
    const { store, editor } = setup();
    store.apply('x', (f) => setGlyph(f, { ...getGlyph(f, A)!, leftBearing: 1 }), A);
    editor.selectGlyph(B);
    store.undo();
    expect(editor.glyph).toBe(A);
  });

  it('falls back to the nearest glyph when the current one disappears', () => {
    const { store, editor } = setup();
    store.load(createFont({ codepoints: [0x40, 0x50] }));
    expect(editor.glyph).toBe(0x40);
  });
});

describe('selection', () => {
  it('selects a clamped rectangle and nudges it as one undo step', () => {
    const { store, editor, rows } = setup();
    selectRect(editor, 1, 1, 9, 2);
    expect(editor.selection).toMatchObject({ x: 1, y: 1, width: 3, height: 2 });
    nudgeSelection(editor, -1, 0);
    expect(rows()).toEqual(['....', '##..', '##..', '....']);
    nudgeSelection(editor, 0, 1);
    expect(rows()).toEqual(['....', '....', '##..', '##..']);
    store.undo();
    expect(rows()).toEqual(['....', '##..', '##..', '....']);
    expect(editor.selection).toBeNull();
  });

  it('keeps pixels the floating selection passes over', () => {
    const { editor, rows } = setup(['#...', '.#..', '....', '....']);
    selectRect(editor, 1, 1, 1, 1);
    nudgeSelection(editor, -1, -1); // over the existing pixel at (0,0)
    expect(rows()).toEqual(['#...', '....', '....', '....']);
    nudgeSelection(editor, 2, 0); // moving on restores it
    expect(rows()).toEqual(['#.#.', '....', '....', '....']);
  });

  it('copies, cuts and pastes regions and whole glyphs', () => {
    const { editor, rows } = setup();
    selectRect(editor, 1, 1, 1, 2);
    cut(editor);
    expect(rows()).toEqual(['....', '..#.', '..#.', '....']);
    deselect(editor);
    paste(editor);
    expect(editor.tool).toBe('selection');
    expect(rows()).toEqual(['....', '.##.', '.##.', '....']);

    deselect(editor);
    copy(editor); // no selection: whole glyph
    editor.selectGlyph(B);
    paste(editor);
    expect(rows()).toEqual(['....', '.##.', '.##.', '....']);
  });

  it('flips and deletes within the selection only', () => {
    const { editor, rows } = setup(['#...', '#...', '...#', '....']);
    selectRect(editor, 0, 0, 1, 1);
    flipSelectionH(editor);
    expect(rows()).toEqual(['.#..', '.#..', '...#', '....']);
    deleteSelection(editor);
    expect(rows()).toEqual(['....', '....', '...#', '....']);
  });

  it('is dropped by unrelated edits', () => {
    const { store, editor } = setup();
    selectAll(editor);
    store.apply('x', (f) => setGlyph(f, { ...getGlyph(f, A)!, leftBearing: 2 }), A);
    expect(editor.selection).toBeNull();
  });
});

describe('tools', () => {
  const tools = createTools();
  const p = (x: number, y: number, extra: Partial<{ button: 0 | 2; shift: boolean }> = {}) => ({
    x,
    y,
    button: 0 as 0 | 2,
    shift: false,
    ...extra,
  });

  it('pencil draws a connected stroke as one undo step; right button erases', () => {
    const { store, editor, rows } = setup(['....', '....', '....', '....']);
    tools.pencil.down(editor, p(0, 0));
    tools.pencil.move(editor, p(3, 3));
    tools.pencil.up(editor, p(3, 3));
    expect(rows()).toEqual(['#...', '.#..', '..#.', '...#']);
    tools.pencil.down(editor, p(1, 1, { button: 2 }));
    tools.pencil.up(editor, p(1, 1));
    expect(rows()[1]).toBe('....');
    store.undo();
    store.undo();
    expect(rows()).toEqual(['....', '....', '....', '....']);
  });

  it('pencil Shift+click draws a line from the last point', () => {
    const { editor, rows } = setup(['....', '....', '....', '....']);
    tools.pencil.down(editor, p(0, 0));
    tools.pencil.up(editor, p(0, 0));
    tools.pencil.down(editor, p(3, 0, { shift: true }));
    tools.pencil.up(editor, p(3, 0));
    expect(rows()[0]).toBe('####');
  });

  it('line redraws from its start and snaps with Shift', () => {
    const { editor, rows } = setup(['....', '....', '....', '....']);
    tools.line.down(editor, p(0, 0));
    tools.line.move(editor, p(3, 1));
    tools.line.move(editor, p(3, 0, { shift: false }));
    tools.line.up(editor, p(3, 0));
    expect(rows()).toEqual(['####', '....', '....', '....']);
    expect(snapAngle(0, 0, 5, 1)).toEqual([5, 0]);
    expect(snapAngle(0, 0, 3, 4)).toEqual([4, 4]);
    expect(snapAngle(0, 0, -1, 6)).toEqual([0, 6]);
  });

  it('rectangles and fill', () => {
    const { editor, rows } = setup(['....', '....', '....', '....']);
    tools.rectangle.down(editor, p(0, 0));
    tools.rectangle.move(editor, p(3, 3));
    tools.rectangle.up(editor, p(3, 3));
    expect(rows()).toEqual(['####', '#..#', '#..#', '####']);
    tools.fill.down(editor, p(1, 1));
    expect(rows()).toEqual(['####', '####', '####', '####']);
    tools.rectangleFilled.down(editor, p(1, 1, { button: 2 }));
    tools.rectangleFilled.move(editor, p(2, 2));
    tools.rectangleFilled.up(editor, p(2, 2));
    expect(rows()).toEqual(['####', '#..#', '#..#', '####']);
  });

  it('cancel restores the state before the gesture', () => {
    const { editor, rows } = setup(['....', '....', '....', '....']);
    tools.line.down(editor, p(0, 0));
    tools.line.move(editor, p(3, 0));
    tools.line.cancel(editor);
    expect(rows()[0]).toBe('....');
  });

  it('selection tool: drag selects, drag inside moves, click deselects', () => {
    const { editor, rows } = setup();
    editor.setTool('selection');
    tools.selection.down(editor, p(1, 1));
    tools.selection.move(editor, p(2, 2));
    tools.selection.up(editor, p(2, 2));
    expect(editor.selection).toMatchObject({ x: 1, y: 1, width: 2, height: 2 });
    tools.selection.down(editor, p(1, 1));
    tools.selection.move(editor, p(2, 1));
    tools.selection.up(editor, p(2, 1));
    expect(rows()).toEqual(['....', '..##', '..##', '....']);
    tools.selection.down(editor, p(0, 3));
    tools.selection.up(editor, p(0, 3));
    expect(editor.selection).toBeNull();
  });
});

describe('character preview state', () => {
  const storageWith = (view: unknown): Storage => {
    const data = new Map([['pixio.editor', JSON.stringify({ view })]]);
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    } as Storage;
  };
  const store = () => new DocumentStore(createFont());

  it('is on with the sans-serif font by default', () => {
    const editor = new Editor(store(), null);
    expect(editor.view.charPreview).toBe(true);
    expect(editor.view.previewFont).toBe('sans');
  });

  it('restores a valid font and ignores an unknown one', () => {
    expect(new Editor(store(), storageWith({ previewFont: 'serif' })).view.previewFont).toBe(
      'serif',
    );
    const editor = new Editor(store(), storageWith({ previewFont: 'fantasy', charPreview: false }));
    expect(editor.view.previewFont).toBe('sans');
    expect(editor.view.charPreview).toBe(false);
  });

  it('restores valid context settings and ignores invalid ones', () => {
    const valid = new Editor(
      store(),
      storageWith({ contextSource: 'text', contextCount: 'edge', contextText: 'nn\n oo?' }),
    );
    expect(valid.view.contextSource).toBe('text');
    expect(valid.view.contextCount).toBe('edge');
    expect(valid.view.contextText).toBe('nn oo?');
    expect(new Editor(store(), storageWith({ contextText: 'HH?HH' })).view.contextText).toBe(
      'HH HH',
    );
    const invalid = new Editor(
      store(),
      storageWith({ contextSource: 'words', contextCount: 7, contextText: 42 }),
    );
    expect(invalid.view.contextSource).toBe('codepoints');
    expect(invalid.view.contextCount).toBe(1);
    expect(invalid.view.contextText).toBe('HH HH');
  });
});

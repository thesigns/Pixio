import { describe, expect, it, vi } from 'vitest';
import { withPixels } from '../src/core/bitmap';
import { createFont, setMeta, updateGlyph, type Font } from '../src/core/font';
import { History } from '../src/core/history';
import { DocumentStore } from '../src/core/store';

const rename = (name: string) => (font: Font) => setMeta(font, { familyName: name });
const dot = (x: number) => (font: Font) =>
  updateGlyph(font, 0x41, (g) => ({ ...g, bitmap: withPixels(g.bitmap, [[x, 0]], 1) }));

describe('History', () => {
  it('drops the oldest entries past the limit and clears redo on push', () => {
    const h = new History<number>(2);
    h.push(1);
    h.push(2);
    h.push(3);
    expect(h.undo()).toBe(3);
    expect(h.undo()).toBe(2);
    expect(h.undo()).toBeUndefined();
    expect(h.redo()).toBe(2);
    h.push(4);
    expect(h.canRedo).toBe(false);
  });
});

describe('DocumentStore', () => {
  const make = () => new DocumentStore(createFont({ codepoints: [0x41] }));

  it('applies, undoes and redoes', () => {
    const store = make();
    const original = store.font;
    store.apply('rename', rename('A'));
    store.apply('rename', rename('B'));
    expect(store.font.meta.familyName).toBe('B');
    expect(store.undo()?.label).toBe('rename');
    expect(store.font.meta.familyName).toBe('A');
    store.undo();
    expect(store.font).toBe(original);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(store.font.meta.familyName).toBe('A');
  });

  it('ignores no-op changes and leaves state intact when fn throws', () => {
    const store = make();
    store.apply('noop', (f) => f);
    expect(store.canUndo).toBe(false);
    expect(() =>
      store.apply('bad', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(store.canUndo).toBe(false);
  });

  it('tracks dirty state relative to the saved snapshot, including undo back to it', () => {
    const store = make();
    expect(store.dirty).toBe(false);
    store.apply('rename', rename('A'));
    expect(store.dirty).toBe(true);
    store.undo();
    expect(store.dirty).toBe(false);
    store.redo();
    store.markSaved();
    expect(store.dirty).toBe(false);
    store.undo();
    expect(store.dirty).toBe(true);
  });

  it('groups a transaction into one undo step and emits previews', () => {
    const store = make();
    const listener = vi.fn();
    store.subscribe(listener);
    store.begin('draw', 0x41);
    store.update(dot(0));
    store.update(dot(1));
    store.commit();
    expect(listener.mock.calls.map(([c]) => c.reason)).toEqual(['preview', 'preview', 'edit']);
    const entry = store.undo();
    expect(entry).toMatchObject({ label: 'draw', glyph: 0x41 });
    expect(store.canUndo).toBe(false);
  });

  it('cancel restores the state before the transaction', () => {
    const store = make();
    const before = store.font;
    store.begin('draw');
    store.update(dot(0));
    store.cancel();
    expect(store.font).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it('an empty transaction pushes nothing; apply inside a transaction throws', () => {
    const store = make();
    store.begin('draw');
    expect(() => store.apply('x', rename('A'))).toThrow();
    store.commit();
    expect(store.canUndo).toBe(false);
  });

  it('undo during a transaction commits it first, then reverts it', () => {
    const store = make();
    const before = store.font;
    store.begin('draw');
    store.update(dot(0));
    store.undo();
    expect(store.font).toBe(before);
    expect(store.inTransaction).toBe(false);
    expect(store.canRedo).toBe(true);
  });

  it('load replaces the document and clears history', () => {
    const store = make();
    store.apply('rename', rename('A'));
    const other = createFont({ codepoints: [] });
    store.load(other, { dirty: true });
    expect(store.font).toBe(other);
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(true);
  });

  it('keeps notifying when a listener throws', () => {
    const store = make();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    store.subscribe(() => {
      throw new Error('bad listener');
    });
    store.subscribe(good);
    store.apply('rename', rename('A'));
    expect(good).toHaveBeenCalledOnce();
    errors.mockRestore();
  });
});

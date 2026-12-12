import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFont, setMeta } from '../src/core/font';
import { DocumentStore } from '../src/core/store';
import { Autosaver, clearAutosave, readAutosave, writeAutosave } from '../src/storage/autosave';
import { serializeProject } from '../src/storage/projectFile';

afterEach(async () => {
  await clearAutosave();
});

describe('autosave storage', () => {
  it('returns null when nothing is saved', async () => {
    expect(await readAutosave()).toBeNull();
  });

  it('writes and restores a session', async () => {
    const font = createFont({ meta: { familyName: 'Saved' }, codepoints: [0x41] });
    await writeAutosave({
      formatVersion: 1,
      project: serializeProject(font),
      dirty: true,
      fileName: 'Saved.pixio',
      savedAt: 123,
    });
    const restored = await readAutosave();
    expect(restored).toMatchObject({ dirty: true, fileName: 'Saved.pixio', savedAt: 123 });
    expect(restored?.font.meta.familyName).toBe('Saved');
  });

  it('ignores a corrupt record', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await writeAutosave({
      formatVersion: 1,
      project: '{oops',
      dirty: false,
      fileName: null,
      savedAt: 0,
    });
    expect(await readAutosave()).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('Autosaver', () => {
  it('debounces store changes and saves the latest state with the dirty flag', async () => {
    const store = new DocumentStore(createFont({ codepoints: [] }));
    const saver = new Autosaver(store, { delay: 40, getFileName: () => 'x.pixio' });
    const write = vi.spyOn(saver, 'flush');
    store.apply('rename', (f) => setMeta(f, { familyName: 'One' }));
    store.apply('rename', (f) => setMeta(f, { familyName: 'Two' }));
    expect(await readAutosave()).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(write).toHaveBeenCalledTimes(1); // two changes, one debounced write
    await saver.flush();
    const restored = await readAutosave();
    expect(restored?.font.meta.familyName).toBe('Two');
    expect(restored).toMatchObject({ dirty: true, fileName: 'x.pixio' });
    saver.stop();
  });

  it('does not save mid-transaction previews until commit', async () => {
    const store = new DocumentStore(createFont({ codepoints: [] }));
    const saver = new Autosaver(store, { delay: 10_000, getFileName: () => null });
    store.begin('rename');
    store.update((f) => setMeta(f, { familyName: 'Draft' }));
    await saver.flush();
    expect(await readAutosave()).toBeNull();
    store.commit();
    await saver.flush();
    expect((await readAutosave())?.font.meta.familyName).toBe('Draft');
    saver.stop();
  });
});

import type { Font } from '../core/font';
import type { DocumentStore } from '../core/store';
import { parseProject, serializeProject } from './projectFile';

/**
 * Autosave of the working project to IndexedDB. The project is stored in the
 * `.pixio` file format, so restoring goes through the same parser and migrations
 * as opening a file.
 */

const DB_NAME = 'pixio';
const DB_VERSION = 1;
const STORE_NAME = 'autosave';
const RECORD_KEY = 'current';

export interface AutosaveRecord {
  formatVersion: 1;
  /** Serialized `.pixio` project. */
  project: string;
  /** Unsaved changes relative to the last file save/open. */
  dirty: boolean;
  /** Name of the file last saved or opened, if any. */
  fileName: string | null;
  savedAt: number;
}

export interface RestoredSession {
  font: Font;
  dirty: boolean;
  fileName: string | null;
  savedAt: number;
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Cannot open IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).catch((error: unknown) => {
    dbPromise = null; // allow a retry later
    throw error;
  });
  return dbPromise;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, mode);
  const result = await promisify(fn(tx.objectStore(STORE_NAME)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  return result;
}

export async function writeAutosave(record: AutosaveRecord): Promise<void> {
  await withStore('readwrite', (store) => store.put(record, RECORD_KEY));
}

export async function clearAutosave(): Promise<void> {
  await withStore('readwrite', (store) => store.delete(RECORD_KEY));
}

/** Restores the autosaved session, or null if there is none or it cannot be read. */
export async function readAutosave(
  onIssue?: (issue: 'unavailable' | 'corrupt', error: unknown) => void,
): Promise<RestoredSession | null> {
  let record: AutosaveRecord | undefined;
  try {
    record = (await withStore('readonly', (store) => store.get(RECORD_KEY))) as
      AutosaveRecord | undefined;
  } catch (error) {
    console.warn('Pixio: autosave unavailable', error);
    onIssue?.('unavailable', error);
    return null;
  }
  if (!record || typeof record.project !== 'string') return null;
  try {
    return {
      font: parseProject(record.project),
      dirty: record.dirty === true,
      fileName: typeof record.fileName === 'string' ? record.fileName : null,
      savedAt: typeof record.savedAt === 'number' ? record.savedAt : 0,
    };
  } catch (error) {
    console.warn('Pixio: autosaved project is corrupt and was ignored', error);
    onIssue?.('corrupt', error);
    return null;
  }
}

export interface AutosaveOptions {
  /** Debounce delay in ms after the last change. */
  delay?: number;
  getFileName: () => string | null;
  /** When this returns false, pending changes are dropped instead of written (inactive tab). */
  isEnabled?: () => boolean;
  /** Called when a write fails, and again with null once a later write succeeds. */
  onStatus?: (error: unknown) => void;
}

/**
 * Debounced autosave driven by store changes. Call `schedule()` after state the
 * store doesn't announce changes (e.g. a file save that only clears the dirty flag).
 */
export class Autosaver {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly unsubscribe: () => void;
  private readonly delay: number;

  constructor(
    private readonly store: DocumentStore,
    private readonly options: AutosaveOptions,
  ) {
    this.delay = options.delay ?? 500;
    this.unsubscribe = store.subscribe((change) => {
      // Mid-stroke previews are saved once the stroke commits.
      if (change.reason !== 'preview') this.schedule();
    });
  }

  schedule(): void {
    this.pending = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** Writes now if a save is pending. Writes are serialized. */
  flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.pending) return this.chain;
    this.pending = false;
    if (this.options.isEnabled && !this.options.isEnabled()) return this.chain;
    const record: AutosaveRecord = {
      formatVersion: 1,
      project: serializeProject(this.store.font),
      dirty: this.store.dirty,
      fileName: this.options.getFileName(),
      savedAt: Date.now(),
    };
    this.chain = this.chain
      .then(() => writeAutosave(record))
      .then(
        () => this.reportStatus(null),
        (error: unknown) => {
          console.warn('Pixio: autosave failed', error);
          this.reportStatus(error);
        },
      );
    return this.chain;
  }

  private failing = false;

  /** Reports a failure once, and the recovery once. */
  private reportStatus(error: unknown): void {
    const failing = error !== null;
    if (failing === this.failing) return;
    this.failing = failing;
    this.options.onStatus?.(error);
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.unsubscribe();
  }
}

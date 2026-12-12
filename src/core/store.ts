import type { Font } from './font';
import { History } from './history';

/** One undoable step: the document before and after, plus context for the UI. */
export interface HistoryEntry {
  /** Short command id, e.g. "draw" or "glyph.flipH". */
  readonly label: string;
  readonly before: Font;
  readonly after: Font;
  /** Glyph the change was made in, so undo/redo can bring it into view. */
  readonly glyph?: number;
}

export type ChangeReason = 'edit' | 'preview' | 'undo' | 'redo' | 'load' | 'saved';

export interface DocumentChange {
  readonly reason: ChangeReason;
  readonly font: Font;
  readonly previous: Font;
  /** The entry that was pushed, undone or redone. */
  readonly entry?: HistoryEntry;
}

export type ChangeListener = (change: DocumentChange) => void;

interface Transaction {
  label: string;
  glyph: number | undefined;
  base: Font;
}

/**
 * Holds the current document and its history. Because fonts are immutable
 * snapshots with structural sharing, an undo entry is just the before/after pair.
 * "Dirty" means the document differs from the last saved (or loaded) snapshot;
 * undoing back to it makes the document clean again.
 */
export class DocumentStore {
  private current: Font;
  private saved: Font | null;
  private readonly history: History<HistoryEntry>;
  private transaction: Transaction | null = null;
  private readonly listeners = new Set<ChangeListener>();

  constructor(font: Font, options: { historyLimit?: number; dirty?: boolean } = {}) {
    this.current = font;
    this.saved = options.dirty ? null : font;
    this.history = new History(options.historyLimit ?? 500);
  }

  get font(): Font {
    return this.current;
  }

  get dirty(): boolean {
    return this.current !== this.saved;
  }

  get canUndo(): boolean {
    return this.history.canUndo || this.inTransaction;
  }

  get canRedo(): boolean {
    return this.history.canRedo && !this.inTransaction;
  }

  get inTransaction(): boolean {
    return this.transaction !== null;
  }

  peekUndo(): HistoryEntry | undefined {
    return this.history.peekUndo();
  }

  peekRedo(): HistoryEntry | undefined {
    return this.history.peekRedo();
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Applies one undoable change. `fn` may throw; then nothing changes. */
  apply(label: string, fn: (font: Font) => Font, glyph?: number): void {
    if (this.transaction) throw new Error(`Cannot apply "${label}" during a transaction`);
    const before = this.current;
    const after = fn(before);
    if (after === before) return;
    const entry: HistoryEntry = { label, before, after, ...(glyph !== undefined && { glyph }) };
    this.history.push(entry);
    this.set('edit', after, entry);
  }

  /** Starts a multi-step change (e.g. a brush stroke) that becomes a single undo step. */
  begin(label: string, glyph?: number): void {
    if (this.transaction) throw new Error(`Transaction "${this.transaction.label}" already open`);
    this.transaction = { label, glyph, base: this.current };
  }

  /** Updates the document inside a transaction; listeners get a 'preview' change. */
  update(fn: (font: Font) => Font): void {
    if (!this.transaction) throw new Error('No open transaction');
    const next = fn(this.current);
    if (next !== this.current) this.set('preview', next);
  }

  commit(): void {
    const tx = this.transaction;
    if (!tx) throw new Error('No open transaction');
    this.transaction = null;
    if (this.current === tx.base) return;
    const entry: HistoryEntry = {
      label: tx.label,
      before: tx.base,
      after: this.current,
      ...(tx.glyph !== undefined && { glyph: tx.glyph }),
    };
    this.history.push(entry);
    this.emit({ reason: 'edit', font: this.current, previous: tx.base, entry });
  }

  cancel(): void {
    const tx = this.transaction;
    if (!tx) return;
    this.transaction = null;
    if (this.current !== tx.base) this.set('preview', tx.base);
  }

  undo(): HistoryEntry | undefined {
    if (this.transaction) this.commit();
    const entry = this.history.undo();
    if (entry) this.set('undo', entry.before, entry);
    return entry;
  }

  redo(): HistoryEntry | undefined {
    if (this.transaction) return undefined;
    const entry = this.history.redo();
    if (entry) this.set('redo', entry.after, entry);
    return entry;
  }

  /** Replaces the document (new project, file open, autosave restore) and clears history. */
  load(font: Font, options: { dirty?: boolean } = {}): void {
    this.transaction = null;
    this.history.clear();
    this.saved = options.dirty ? null : font;
    this.set('load', font);
  }

  /**
   * Marks a snapshot as saved to a file (default: the current one). Pass the
   * snapshot that was actually written, in case edits happened while saving.
   * Listeners get a 'saved' change.
   */
  markSaved(font: Font = this.current): void {
    this.saved = font;
    this.emit({ reason: 'saved', font: this.current, previous: this.current });
  }

  private set(reason: ChangeReason, font: Font, entry?: HistoryEntry): void {
    const previous = this.current;
    this.current = font;
    this.emit({ reason, font, previous, ...(entry && { entry }) });
  }

  private emit(change: DocumentChange): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch (error) {
        console.error('Pixio: document listener failed', error);
      }
    }
  }
}

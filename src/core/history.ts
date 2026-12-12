/** Bounded undo/redo stacks. Pushing a new entry clears the redo stack. */
export class History<T> {
  private readonly undoStack: T[] = [];
  private readonly redoStack: T[] = [];

  constructor(readonly limit = 500) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('History limit must be ≥ 1');
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoSize(): number {
    return this.undoStack.length;
  }

  push(entry: T): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  /** Returns the entry to revert, moving it to the redo stack. */
  undo(): T | undefined {
    const entry = this.undoStack.pop();
    if (entry !== undefined) this.redoStack.push(entry);
    return entry;
  }

  /** Returns the entry to re-apply, moving it back to the undo stack. */
  redo(): T | undefined {
    const entry = this.redoStack.pop();
    if (entry !== undefined) this.undoStack.push(entry);
    return entry;
  }

  peekUndo(): T | undefined {
    return this.undoStack[this.undoStack.length - 1];
  }

  peekRedo(): T | undefined {
    return this.redoStack[this.redoStack.length - 1];
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

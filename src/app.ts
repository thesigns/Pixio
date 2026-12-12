import { createFont, type Font } from './core/font';
import { DocumentStore } from './core/store';
import { type MessageKey, t } from './i18n';
import { Autosaver, readAutosave } from './storage/autosave';
import { TabLock } from './storage/tabLock';
import {
  FILE_EXTENSION,
  MIME_TYPE,
  ProjectFileError,
  type ProjectFileErrorCode,
  parseProject,
  projectFileName,
  serializeProject,
} from './storage/projectFile';
import { confirmDialog } from './ui/dialog';
import { type FileType, openTextFile, saveTextFile } from './ui/fileIO';
import { showToast } from './ui/toast';

const PROJECT_FILE: FileType = {
  description: 'Pixio project',
  mime: MIME_TYPE,
  extension: FILE_EXTENSION,
};

const FILE_ERROR_KEYS: Record<ProjectFileErrorCode, MessageKey> = {
  invalidJson: 'error.file.invalidJson',
  notPixio: 'error.file.notPixio',
  unsupportedVersion: 'error.file.unsupportedVersion',
  invalidData: 'error.file.invalidData',
};

/** Application controller: the document store, file state and autosave. */
export class App {
  readonly store: DocumentStore;
  /** Name of the file last opened or saved; null for a project never saved to a file. */
  fileName: string | null;
  private fileHandle: FileSystemFileHandle | null = null;
  private readonly autosaver: Autosaver;
  private busy = false;

  /**
   * Creates the app: claims the editing lock if no other tab holds it, then
   * restores the autosaved session (also shown, read-only, in inactive tabs).
   */
  static async start(): Promise<App> {
    const lock = new TabLock();
    await lock.tryAcquire();
    const restored = await readAutosave((issue) =>
      // Shown after the UI is up, so the toast has a page to live on.
      setTimeout(() =>
        showToast(
          t(issue === 'corrupt' ? 'autosave.corrupt' : 'autosave.unavailable'),
          'error',
          8000,
        ),
      ),
    );
    return new App(
      lock,
      restored?.font ?? createFont(),
      restored?.dirty ?? false,
      restored?.fileName ?? null,
    );
  }

  private constructor(
    readonly lock: TabLock,
    font: Font,
    dirty: boolean,
    fileName: string | null,
  ) {
    this.store = new DocumentStore(font, { dirty });
    this.fileName = fileName;
    this.autosaver = new Autosaver(this.store, {
      getFileName: () => this.fileName,
      isEnabled: () => lock.state === 'active',
      onStatus: (error) =>
        error === null
          ? showToast(t('autosave.recovered'))
          : showToast(t('autosave.failed'), 'error', 8000),
    });
    lock.setHooks({
      beforeRelease: () => this.autosaver.flush(),
      afterAcquire: async () => {
        // Continue from what the previously active tab saved.
        const latest = await readAutosave();
        this.fileHandle = null;
        this.fileName = latest?.fileName ?? null;
        this.store.load(latest?.font ?? createFont(), { dirty: latest?.dirty ?? false });
      },
    });
    const flush = (): void => void this.autosaver.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  /** Name shown in the UI: the file name, or the family name for unsaved projects. */
  get projectName(): string {
    return this.fileName ?? this.store.font.meta.familyName;
  }

  async save(saveAs = false): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const font = this.store.font;
      const result = await saveTextFile(
        serializeProject(font),
        this.fileName ?? projectFileName(font),
        PROJECT_FILE,
        saveAs ? null : this.fileHandle,
      );
      if (!result) return; // cancelled
      this.fileHandle = result.handle;
      this.fileName = result.name;
      this.store.markSaved(font);
      showToast(t('toast.saved', { name: result.name }));
    } catch (error) {
      console.error('Pixio: save failed', error);
      showToast(t('error.save'), 'error');
    } finally {
      this.busy = false;
    }
  }

  /** Replaces the project with a new one (the caller confirms discarding changes). */
  newProject(font: Font): void {
    this.fileHandle = null;
    this.fileName = null;
    this.store.load(font);
  }

  async open(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (this.store.dirty) {
        const discard = await confirmDialog({
          title: t('confirm.discard.title'),
          message: t('confirm.discard.message'),
          confirmLabel: t('confirm.discard.confirm'),
          danger: true,
        });
        if (!discard) return;
      }
      const file = await openTextFile(PROJECT_FILE);
      if (!file) return; // cancelled
      let font: Font;
      try {
        font = parseProject(file.text);
      } catch (error) {
        showToast(describeOpenError(file.name, error), 'error');
        return;
      }
      this.fileHandle = file.handle;
      this.fileName = file.name;
      this.store.load(font);
      showToast(t('toast.opened', { name: file.name }));
    } catch (error) {
      console.error('Pixio: open failed', error);
      showToast(t('error.open', { name: '' }), 'error');
    } finally {
      this.busy = false;
    }
  }
}

function describeOpenError(name: string, error: unknown): string {
  const prefix = t('error.open', { name });
  if (error instanceof ProjectFileError) {
    return `${prefix} ${t(FILE_ERROR_KEYS[error.code], { detail: error.detail })}`;
  }
  console.error('Pixio: unexpected error while opening a file', error);
  return prefix;
}

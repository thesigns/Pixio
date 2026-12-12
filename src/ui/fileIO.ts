/**
 * Opening and saving text files. Uses the File System Access API where available
 * (Chrome/Edge: real "Save" to the same file), otherwise falls back to a file
 * input and a download link.
 */

interface FilePickerAcceptType {
  description: string;
  accept: Record<string, string[]>;
}

interface PickerWindow {
  showOpenFilePicker?: (options: {
    types: FilePickerAcceptType[];
    excludeAcceptAllOption?: boolean;
    multiple?: boolean;
  }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: FilePickerAcceptType[];
  }) => Promise<FileSystemFileHandle>;
}

export interface FileType {
  description: string;
  mime: string;
  extension: string;
}

export interface OpenedFile {
  name: string;
  text: string;
  handle: FileSystemFileHandle | null;
}

export interface SavedFile {
  name: string;
  handle: FileSystemFileHandle | null;
}

/** Read lazily so the module can be imported outside a browser (tests). */
const picker = (): PickerWindow => window as unknown as PickerWindow;

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function acceptTypes(type: FileType): FilePickerAcceptType[] {
  return [{ description: type.description, accept: { [type.mime]: [type.extension] } }];
}

/** Lets the user pick a file. Resolves to null if they cancel. */
export async function openTextFile(type: FileType): Promise<OpenedFile | null> {
  const showOpenFilePicker = picker().showOpenFilePicker?.bind(window);
  if (showOpenFilePicker) {
    try {
      const [handle] = await showOpenFilePicker({ types: acceptTypes(type) });
      if (!handle) return null;
      const file = await handle.getFile();
      return { name: file.name, text: await file.text(), handle };
    } catch (error) {
      if (isAbort(error)) return null;
      throw error;
    }
  }

  const file = await new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `${type.extension},${type.mime}`;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
  return file ? { name: file.name, text: await file.text(), handle: null } : null;
}

/**
 * Saves text. With a handle, writes to that file without asking; otherwise asks
 * for a location (or downloads, where the picker is unavailable).
 * Resolves to null if the user cancels.
 */
export async function saveTextFile(
  text: string,
  suggestedName: string,
  type: FileType,
  handle: FileSystemFileHandle | null,
): Promise<SavedFile | null> {
  const showSaveFilePicker = picker().showSaveFilePicker?.bind(window);
  if (showSaveFilePicker) {
    try {
      const target =
        handle ??
        (await showSaveFilePicker({
          suggestedName,
          types: acceptTypes(type),
        }));
      const writable = await target.createWritable();
      await writable.write(text);
      await writable.close();
      return { name: target.name, handle: target };
    } catch (error) {
      if (isAbort(error)) return null;
      throw error;
    }
  }

  downloadBlob(new Blob([text], { type: type.mime }), suggestedName);
  return { name: suggestedName, handle: null };
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

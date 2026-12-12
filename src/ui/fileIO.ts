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
    id?: string;
  }) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (options: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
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

// --- Binary files (export) ---------------------------------------------------------

export interface BinaryFile {
  name: string;
  type: FileType;
  bytes: Uint8Array;
}

/** Where exported files go: one picked file, a picked folder, or browser downloads. */
export type SaveTarget =
  | { kind: 'file'; handle: FileSystemFileHandle }
  | { kind: 'directory'; handle: FileSystemDirectoryHandle }
  | { kind: 'download' };

/**
 * Asks where to save: a file for one file, a folder for several (where the File
 * System Access API exists), otherwise downloads. Call it straight from a click,
 * before any slow work, because the pickers need a recent user gesture.
 * Resolves to null if the user cancels.
 */
export async function pickSaveTarget(
  files: readonly { name: string; type: FileType }[],
): Promise<SaveTarget | null> {
  const { showSaveFilePicker, showDirectoryPicker } = picker();
  try {
    if (files.length === 1 && showSaveFilePicker) {
      const [file] = files;
      const handle = await showSaveFilePicker.call(window, {
        suggestedName: file!.name,
        types: acceptTypes(file!.type),
        id: 'pixio-export',
      });
      return { kind: 'file', handle };
    }
    if (files.length > 1 && showDirectoryPicker) {
      const handle = await showDirectoryPicker.call(window, {
        id: 'pixio-export',
        mode: 'readwrite',
      });
      return { kind: 'directory', handle };
    }
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
  return { kind: 'download' };
}

async function writeHandle(handle: FileSystemFileHandle, bytes: Uint8Array): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(bytes as BufferSource);
  await writable.close();
}

/** Writes the files to the target. Returns the folder name for a folder target. */
export async function saveBinaryFiles(
  target: SaveTarget,
  files: readonly BinaryFile[],
): Promise<string | null> {
  if (target.kind === 'file') {
    await writeHandle(target.handle, files[0]!.bytes);
    return null;
  }
  if (target.kind === 'directory') {
    for (const file of files) {
      await writeHandle(await target.handle.getFileHandle(file.name, { create: true }), file.bytes);
    }
    return target.handle.name;
  }
  for (const file of files)
    downloadBlob(new Blob([file.bytes as BlobPart], { type: file.type.mime }), file.name);
  return null;
}

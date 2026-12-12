/** Loads font bytes through the browser (Chrome's OTS sanitizer checks them). */

let counter = 0;

export interface LoadedTestFont {
  family: string;
  face: FontFace;
}

export async function loadTestFont(bytes: Uint8Array): Promise<LoadedTestFont> {
  const family = `PixioTest${++counter}`;
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const face = new FontFace(family, buffer);
  await face.load();
  document.fonts.add(face);
  return { family, face };
}

export function unloadTestFont(font: LoadedTestFont | null): void {
  if (font) document.fonts.delete(font.face);
}

/** A readable reason for a failed load. Chrome reports OTS rejections only in the console. */
export function fontLoadError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${message} (the browser rejected the font; see the console for details)`;
}

/** Loads the font, checks that the text can render with it, and unloads it. */
export async function testFontInBrowser(
  bytes: Uint8Array,
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  let loaded: LoadedTestFont | null = null;
  try {
    loaded = await loadTestFont(bytes);
    const ok = document.fonts.check(`16px "${loaded.family}"`, text || ' ');
    return ok ? { ok } : { ok, error: 'The font loaded but cannot render the text' };
  } catch (error) {
    return { ok: false, error: fontLoadError(error) };
  } finally {
    unloadTestFont(loaded);
  }
}

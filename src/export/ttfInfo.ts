import type { SfntTable } from './sfnt';

/** `head.fontRevision` (16.16 fixed) of a parsed font, or 1 when absent. */
export function fontRevisionFromTtf(tables: readonly SfntTable[]): number {
  const head = tables.find((t) => t.tag === 'head');
  if (!head || head.data.length < 8) return 1;
  const view = new DataView(head.data.buffer, head.data.byteOffset, head.data.byteLength);
  return view.getInt32(4) / 65536;
}

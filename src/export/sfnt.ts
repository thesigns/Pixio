/** Reads the table directory of an sfnt (TrueType) font. */
export interface SfntTable {
  tag: string;
  checksum: number;
  data: Uint8Array;
}

export interface Sfnt {
  flavor: number;
  tables: SfntTable[];
}

export function readSfnt(bytes: Uint8Array): Sfnt {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12) throw new Error('Not an sfnt font: too short');
  const flavor = view.getUint32(0);
  const numTables = view.getUint16(4);
  const tables: SfntTable[] = [];
  for (let i = 0; i < numTables; i++) {
    const record = 12 + 16 * i;
    const tag = String.fromCharCode(...bytes.subarray(record, record + 4));
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length > bytes.length) throw new Error(`Table ${tag} is out of bounds`);
    tables.push({
      tag,
      checksum: view.getUint32(record + 4),
      data: bytes.subarray(offset, offset + length),
    });
  }
  return { flavor, tables };
}

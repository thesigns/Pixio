import { ByteWriter } from './binary';
import { readSfnt } from './sfnt';
import { fontRevisionFromTtf } from './ttfInfo';

/** zlib-compresses data with the platform's CompressionStream (browsers and Node 18+). */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Wraps a TTF in WOFF 1.0: every table is zlib-compressed, or stored as is when
 * compression does not make it smaller. No metadata or private blocks.
 */
export async function buildWoff(ttf: Uint8Array): Promise<Uint8Array> {
  const { flavor, tables } = readSfnt(ttf);
  const sorted = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const stored = await Promise.all(
    sorted.map(async (table) => {
      const compressed = await deflate(table.data);
      return compressed.length < table.data.length ? compressed : table.data;
    }),
  );

  const headerSize = 44;
  const directorySize = 20 * sorted.length;
  const totalSfntSize =
    12 + 16 * sorted.length + sorted.reduce((sum, t) => sum + Math.ceil(t.data.length / 4) * 4, 0);
  let offset = headerSize + directorySize;
  const offsets = stored.map((data) => {
    const current = offset;
    offset += Math.ceil(data.length / 4) * 4;
    return current;
  });

  const revision = fontRevisionFromTtf(tables);
  const major = Math.floor(revision);
  const w = new ByteWriter()
    .tag('wOFF')
    .u32(flavor)
    .u32(offset) // total length: every table is padded to 4 bytes
    .u16(sorted.length)
    .u16(0)
    .u32(totalSfntSize)
    .u16(Math.min(0xffff, major))
    .u16(Math.min(0xffff, Math.round((revision - major) * 1000)))
    .u32(0) // metaOffset
    .u32(0)
    .u32(0)
    .u32(0) // privOffset
    .u32(0);
  sorted.forEach((table, i) => {
    w.tag(table.tag)
      .u32(offsets[i]!)
      .u32(stored[i]!.length)
      .u32(table.data.length)
      .u32(table.checksum);
  });
  for (const data of stored) w.bytes(data).align(4);
  return w.toBytes();
}

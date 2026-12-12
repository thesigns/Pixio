/** Growable big-endian byte writer for OpenType tables. */
export class ByteWriter {
  private buffer = new Uint8Array(256);
  private view = new DataView(this.buffer.buffer);
  private length = 0;

  get size(): number {
    return this.length;
  }

  /** Grows the buffer if needed and returns the write offset. Call before reading `view`. */
  private reserve(bytes: number): number {
    const offset = this.length;
    const needed = offset + bytes;
    if (needed > this.buffer.length) {
      let capacity = this.buffer.length * 2;
      while (capacity < needed) capacity *= 2;
      const next = new Uint8Array(capacity);
      next.set(this.buffer.subarray(0, this.length));
      this.buffer = next;
      this.view = new DataView(next.buffer);
    }
    this.length = needed;
    return offset;
  }

  u8(value: number): this {
    const offset = this.reserve(1);
    this.view.setUint8(offset, value);
    return this;
  }

  i8(value: number): this {
    const offset = this.reserve(1);
    this.view.setInt8(offset, value);
    return this;
  }

  u16(value: number): this {
    checkRange(value, 0, 0xffff, 'uint16');
    const offset = this.reserve(2);
    this.view.setUint16(offset, value);
    return this;
  }

  i16(value: number): this {
    checkRange(value, -0x8000, 0x7fff, 'int16');
    const offset = this.reserve(2);
    this.view.setInt16(offset, value);
    return this;
  }

  u32(value: number): this {
    checkRange(value, 0, 0xffffffff, 'uint32');
    const offset = this.reserve(4);
    this.view.setUint32(offset, value);
    return this;
  }

  i32(value: number): this {
    const offset = this.reserve(4);
    this.view.setInt32(offset, value);
    return this;
  }

  /** 16.16 fixed-point number. */
  fixed(value: number): this {
    return this.i32(Math.round(value * 65536));
  }

  /** LONGDATETIME: seconds since 1904-01-01 UTC, as a signed 64-bit integer. */
  dateTime(date: Date): this {
    const seconds = Math.floor(date.getTime() / 1000) + 2082844800;
    return this.u32(Math.floor(seconds / 0x100000000)).u32(seconds % 0x100000000);
  }

  tag(tag: string): this {
    if (!/^[\x20-\x7e]{4}$/.test(tag)) throw new RangeError(`Invalid tag "${tag}"`);
    for (let i = 0; i < 4; i++) this.u8(tag.charCodeAt(i));
    return this;
  }

  bytes(data: Uint8Array): this {
    const offset = this.reserve(data.length);
    this.buffer.set(data, offset);
    return this;
  }

  /** Pads with zeros to a multiple of `alignment` bytes. */
  align(alignment = 4): this {
    while (this.length % alignment !== 0) this.u8(0);
    return this;
  }

  /** Overwrites a uint32 at an earlier offset. */
  setU32(offset: number, value: number): void {
    this.view.setUint32(offset, value >>> 0);
  }

  toBytes(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

function checkRange(value: number, min: number, max: number, type: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${value} does not fit in ${type}`);
  }
}

/** OpenType table checksum: the sum of big-endian uint32 words, zero-padded. */
export function tableChecksum(data: Uint8Array): number {
  let sum = 0;
  const full = data.length - (data.length % 4);
  for (let i = 0; i < full; i += 4) {
    sum =
      (sum + ((data[i]! << 24) | (data[i + 1]! << 16) | (data[i + 2]! << 8) | data[i + 3]!)) >>> 0;
  }
  if (full < data.length) {
    let last = 0;
    for (let i = 0; i < 4; i++) last = (last << 8) | (data[full + i] ?? 0);
    sum = (sum + (last >>> 0)) >>> 0;
  }
  return sum;
}

/** Big-endian UTF-16 encoding (name table strings). */
export function utf16be(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i * 2] = code >> 8;
    out[i * 2 + 1] = code & 0xff;
  }
  return out;
}

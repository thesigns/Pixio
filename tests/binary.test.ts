import { describe, expect, it } from 'vitest';
import { ByteWriter, tableChecksum, utf16be } from '../src/export/binary';

describe('ByteWriter', () => {
  it('writes big-endian values and grows past its initial capacity', () => {
    const w = new ByteWriter();
    for (let i = 0; i < 1000; i++) w.u32(i);
    w.u16(0xabcd).i16(-2).fixed(1.5).tag('glyf');
    const bytes = w.toBytes();
    const view = new DataView(bytes.buffer);
    expect(bytes.length).toBe(4000 + 2 + 2 + 4 + 4);
    expect(view.getUint32(999 * 4)).toBe(999);
    expect(view.getUint16(4000)).toBe(0xabcd);
    expect(view.getInt16(4002)).toBe(-2);
    expect(view.getInt32(4004)).toBe(0x18000);
    expect(String.fromCharCode(...bytes.subarray(4008))).toBe('glyf');
  });

  it('rejects values that do not fit', () => {
    expect(() => new ByteWriter().u16(70000)).toThrow(RangeError);
    expect(() => new ByteWriter().i16(-40000)).toThrow(RangeError);
    expect(() => new ByteWriter().u16(1.5)).toThrow(RangeError);
    expect(() => new ByteWriter().tag('abc')).toThrow(RangeError);
  });

  it('writes 1904-based dates and aligns', () => {
    const bytes = new ByteWriter()
      .dateTime(new Date('1970-01-01T00:00:00Z'))
      .u8(1)
      .align(4)
      .toBytes();
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0)).toBe(0);
    expect(view.getUint32(4)).toBe(2082844800);
    expect(bytes.length).toBe(12);
  });
});

describe('helpers', () => {
  it('computes checksums with zero padding', () => {
    expect(tableChecksum(new Uint8Array([0, 0, 0, 1, 0, 0, 0, 2]))).toBe(3);
    expect(tableChecksum(new Uint8Array([1]))).toBe(0x01000000);
    expect(tableChecksum(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 2]))).toBe(1);
  });

  it('encodes UTF-16BE including surrogate pairs', () => {
    expect(Array.from(utf16be('Ał'))).toEqual([0, 0x41, 0x01, 0x42]);
    expect(utf16be('😀')).toHaveLength(4);
  });
});

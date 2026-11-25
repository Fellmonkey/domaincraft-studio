import { describe, it, expect } from 'vitest';
import { createZip, crc32 } from '@/lib/zip';

const FIXED = new Date(2024, 0, 15, 10, 30, 0);
const decoder = new TextDecoder();

function eocd(zip: Uint8Array): DataView {
  // EOCD is the final 22 bytes (no comment).
  return new DataView(zip.buffer, zip.byteOffset + zip.length - 22, 22);
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('createZip', () => {
  it('writes a valid single-entry archive', () => {
    const zip = createZip([{ path: 'src/a.txt', content: '123456789' }], FIXED);
    const view = new DataView(zip.buffer, zip.byteOffset);

    // Local file header.
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0); // method store
    expect(view.getUint32(14, true)).toBe(0xcbf43926); // crc of content
    const nameLen = view.getUint16(26, true);
    const dataLen = view.getUint32(18, true);
    expect(nameLen).toBe(9);
    expect(dataLen).toBe(9);
    expect(decoder.decode(zip.subarray(30, 30 + nameLen))).toBe('src/a.txt');
    expect(decoder.decode(zip.subarray(30 + nameLen, 30 + nameLen + dataLen))).toBe('123456789');

    // Central directory + EOCD.
    const e = eocd(zip);
    expect(e.getUint32(0, true)).toBe(0x06054b50);
    expect(e.getUint16(10, true)).toBe(1); // total entries
    const centralStart = e.getUint32(16, true);
    expect(new DataView(zip.buffer, zip.byteOffset + centralStart).getUint32(0, true)).toBe(0x02014b50);
  });

  it('counts multiple entries and keeps UTF-8 content intact', () => {
    const content = 'héllo wörld — ünïcode';
    const zip = createZip(
      [
        { path: 'a.txt', content },
        { path: 'dir/b.txt', content: '' },
      ],
      FIXED,
    );
    const e = eocd(zip);
    expect(e.getUint16(10, true)).toBe(2);
    expect(decoder.decode(zip)).toContain(content);
  });

  it('empty archive is just the end-of-central-directory record', () => {
    const zip = createZip([], FIXED);
    expect(zip.length).toBe(22);
    expect(eocd(zip).getUint16(10, true)).toBe(0);
  });
});

import { describe, it, expect, beforeAll } from 'vitest';
import { SHARE_HASH_PREFIX, decodeShare, encodeShare, shareSupported } from '@/lib/share-link';

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.CompressionStream === 'undefined') {
    const web = (await import('node:stream/web')) as unknown as Record<string, unknown>;
    g.CompressionStream = web.CompressionStream;
    g.DecompressionStream = web.DecompressionStream;
  }
});

const SAMPLE = `project:
  name: MyShop
entities:
  Product:
    fields:
      id: uuid [primary]
      title: string [required, max:200]
`;

describe('share-link', () => {
  it('is supported after polyfill', () => {
    expect(shareSupported()).toBe(true);
  });

  it('round-trips yaml through encode/decode', async () => {
    const encoded = await encodeShare(SAMPLE);
    expect(await decodeShare(SHARE_HASH_PREFIX + encoded)).toBe(SAMPLE);
  });

  it('produces url-safe base64url (no +, /, or padding)', async () => {
    const encoded = await encodeShare(SAMPLE + SAMPLE + SAMPLE);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('returns null for a non-share hash', async () => {
    expect(await decodeShare('#section')).toBeNull();
    expect(await decodeShare('')).toBeNull();
  });

  it('returns null for garbage payloads', async () => {
    expect(await decodeShare(SHARE_HASH_PREFIX + '!!!not-base64!!!')).toBeNull();
    expect(await decodeShare(SHARE_HASH_PREFIX + 'aGVsbG8')).toBeNull(); // "hello", not deflate
  });
});

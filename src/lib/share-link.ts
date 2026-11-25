// Share links: the model travels in the URL hash as deflate-compressed
// base64url. Native CompressionStream needs a secure context and a modern
// browser; callers check `shareSupported()` and disable the button instead
// of falling back to a second, divergent encoding.

export const SHARE_HASH_PREFIX = '#s=';

export function shareSupported(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
}

export async function encodeShare(yamlText: string): Promise<string> {
  const bytes = new TextEncoder().encode(yamlText);
  const compressed = await pump(bytes, new CompressionStream('deflate'));
  return base64UrlEncode(new Uint8Array(compressed));
}

export async function decodeShare(hash: string): Promise<string | null> {
  if (!hash.startsWith(SHARE_HASH_PREFIX)) return null;
  const payload = hash.slice(SHARE_HASH_PREFIX.length).trim();
  if (!payload) return null;
  try {
    const compressed = base64UrlDecode(payload);
    const decompressed = await pump(compressed, new DecompressionStream('deflate'));
    return new TextDecoder().decode(decompressed);
  } catch {
    return null;
  }
}

// Feed bytes through a Compression/DecompressionStream via writable writer
// (Blob.stream() is unavailable in some environments, e.g. jsdom).
async function pump(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<ArrayBuffer> {
  const writer = stream.writable.getWriter();
  const readerPromise = new Response(stream.readable as BodyInit).arrayBuffer();
  const writePromise = (async () => {
    await writer.write(bytes as BufferSource);
    await writer.close();
  })();
  const [result] = await Promise.all([readerPromise, writePromise]);
  return result;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlDecode(payload: string): Uint8Array {
  const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

const key = (userId: string, id: string) => `img:${userId}:${id}`;

export async function putImage(
  kv: KVNamespace,
  userId: string,
  bytes: ArrayBuffer,
  contentType: string,
): Promise<string> {
  const id = crypto.randomUUID();
  await kv.put(key(userId, id), bytes, { metadata: { contentType } });
  return id;
}

export async function getImage(
  kv: KVNamespace,
  userId: string,
  id: string,
): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  const { value, metadata } = await kv.getWithMetadata<{ contentType?: string }>(
    key(userId, id),
    'arrayBuffer',
  );
  if (!value) return null;
  return { body: value, contentType: metadata?.contentType ?? 'application/octet-stream' };
}

export async function deleteImages(kv: KVNamespace, userId: string, ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => kv.delete(key(userId, id))));
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IMAGE_ACCEPT = 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5';

const startsWith = (b: Uint8Array, at: number, sig: readonly number[]) =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Identifies the image type from magic bytes; null when it is not a supported image. */
export function sniffImageType(b: Uint8Array): string | null {
  if (startsWith(b, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, 0, ascii('RIFF')) && startsWith(b, 8, ascii('WEBP'))) return 'image/webp';
  if (startsWith(b, 0, ascii('GIF87a')) || startsWith(b, 0, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(b, 4, ascii('ftyp')) && (startsWith(b, 8, ascii('avif')) || startsWith(b, 8, ascii('avis')))) {
    return 'image/avif';
  }
  return null;
}

/**
 * Downloads an image from an http(s) URL with browser-like headers (many sites block bare
 * requests); the type is sniffed from the bytes. Returns null on any problem.
 */
export async function downloadRemoteImage(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs = 10_000,
  referer?: string | null,
): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const res = await fetchFn(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: IMAGE_ACCEPT,
        ...(referer ? { Referer: referer } : {}),
      },
    });
    if (!res.ok || !res.body) return null;
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null;

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const contentType = sniffImageType(out);
    return contentType ? { bytes: out.buffer, contentType } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

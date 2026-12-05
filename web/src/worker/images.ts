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

export async function imageExists(kv: KVNamespace, userId: string, id: string): Promise<boolean> {
  return (await kv.get(key(userId, id), 'arrayBuffer')) !== null;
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

/** Downloads an image from an http(s) URL; returns null on any problem. */
export async function downloadRemoteImage(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs = 10_000,
): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const res = await fetchFn(parsed.toString(), { signal: controller.signal });
    if (!res.ok || !res.body) return null;
    const contentType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.includes(contentType)) return null;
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
    return { bytes: out.buffer, contentType };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

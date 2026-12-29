/** Images shared from another app; public/sw.js stores them here (keep the name in step). */
const CACHE = 'zdielane-obrazky';

export const SHARED_PATH = '/zdielane';

export function registerShareWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  // Without it the app works as before, only sharing into it does not.
  navigator.serviceWorker.register('/sw.js').catch((e: unknown) => console.error(e));
}

/** Non-consuming read; call clearSharedImages once the user has decided what to do with them. */
export async function readSharedImages(): Promise<File[]> {
  if (!('caches' in globalThis)) return [];
  const cache = await caches.open(CACHE);
  const files: File[] = [];
  for (const request of await cache.keys()) {
    const res = await cache.match(request);
    if (!res) continue;
    const name = decodeURIComponent(res.headers.get('X-File-Name') ?? 'obrazok');
    files.push(new File([await res.blob()], name, { type: res.headers.get('Content-Type') ?? '' }));
  }
  return files;
}

export async function clearSharedImages(): Promise<void> {
  if ('caches' in globalThis) await caches.delete(CACHE);
}

let photo: Blob | null = null;

/** Hands a shared photo over to the editor of an existing recipe (opened with ?fotka=zdielana). */
export function setSharedPhoto(p: Blob): void {
  photo = p;
}

export function peekSharedPhoto(): Blob | null {
  return photo;
}

export function clearSharedPhoto(): void {
  photo = null;
}

// Service worker with one job: take images shared from another app (manifest "share_target").
// The browser sends them as POST /zdielat; they wait in Cache Storage until the page /zdielane
// picks them up (keep the names in step with src/client/lib/shared-images.ts).
// Every other request goes to the network as if this file did not exist.
const CACHE = 'zdielane-obrazky';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/zdielat') {
    event.respondWith(receive(event.request));
  }
});

async function receive(request) {
  try {
    await caches.delete(CACHE); // a new share replaces an unfinished one
    const form = await request.formData();
    const files = form.getAll('obrazky').filter((f) => typeof f !== 'string' && f.size > 0);
    const cache = await caches.open(CACHE);
    for (const [i, file] of files.entries()) {
      await cache.put(
        `/zdielane-obrazky/${i}`,
        new Response(file, {
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
          },
        }),
      );
    }
  } catch (err) {
    console.error('share_failed', err); // the page then says that nothing arrived
  }
  return Response.redirect(new URL('/zdielane', self.location.origin).href, 303);
}

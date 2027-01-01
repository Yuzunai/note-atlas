const SHELL = 'note-atlas-shell-v2';
const TILES = 'note-atlas-tiles-v1';
const ASSETS = ['/', '/index.html'];
self.addEventListener('install', event => { event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![SHELL, TILES].includes(k)).map(k => caches.delete(k))))); self.clients.claim(); });
function tileFresh(response) {
  const cc = response.headers.get('cache-control') || '';
  const maxAge = Number((cc.match(/max-age=(\d+)/i) || [])[1]);
  const date = Date.parse(response.headers.get('date') || '') || Date.now();
  const age = Number(response.headers.get('age') || 0) * 1000;
  if (maxAge > 0) return Date.now() < date + maxAge * 1000 - age;
  const expires = Date.parse(response.headers.get('expires') || '');
  if (expires) return Date.now() < expires;
  return Date.now() - date < 7 * 24 * 60 * 60 * 1000;
}
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.hostname.endsWith('tile.openstreetmap.org')) {
    event.respondWith((async () => {
      const cache = await caches.open(TILES);
      const cached = await cache.match(event.request);
      if (cached && tileFresh(cached)) return cached;
      try {
        const response = await fetch(event.request);
        if (response.ok && tileFresh(response)) await cache.put(event.request, response.clone());
        return response;
      } catch { if (cached) return cached; return new Response('', { status: 504, statusText: 'Offline tile not cached' }); }
    })());
    return;
  }
  if (url.origin === location.origin) event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request).then(response => { if (response.ok) caches.open(SHELL).then(cache => cache.put(event.request, response.clone())); return response; }).catch(() => caches.match('/index.html'))));
});

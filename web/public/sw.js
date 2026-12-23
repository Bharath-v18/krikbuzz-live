// Offline scorecard: network first, fall back to the last copy. Also shows wicket pushes.
const CACHE = 'krikbuzz-v1';
const OFFLINE_API = /^\/api\/matches(\/demo(\/(scorecard|recent))?)?$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await (await fetch('/', { cache: 'reload' })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll(['/', '/icon.svg', '/manifest.webmanifest', ...assets]);
    await cache.addAll(['/api/matches/demo', '/api/matches/demo/scorecard', '/api/matches/demo/recent']);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') && !OFFLINE_API.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(request) || (request.mode === 'navigate' && await cache.match('/'));
      if (cached) return cached;
      throw error;
    }
  })());
});

self.addEventListener('push', (event) => {
  const data = event.data?.json() || { title: 'Krikbuzz Live', body: '' };
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icon.svg', tag: 'wicket' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});

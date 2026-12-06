// Shared service worker for the installable games (registered per folder by
// install.js). Network first, so new word lists show up straight away; the
// cached copy is only used when the device is offline.
const CACHE = 'oakley-' + (new URL(self.registration.scope).pathname.replace(/\//g, '') || 'root');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
    event.respondWith(
        fetch(request)
            .then(response => {
                if (response.status === 200) {
                    const copy = response.clone();
                    caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
                }
                return response;
            })
            .catch(() => caches.match(request, { ignoreSearch: true }).then(cached => cached || Response.error()))
    );
});

/* INKWELL service worker — offline shell + runtime caching. Manuscripts live in IndexedDB, not here. */
const VERSION = 'inkwell-v4';
const PRECACHE = `${VERSION}-precache`;
const RUNTIME = `${VERSION}-runtime`;

const BASE = new URL('./', self.location.href).pathname;
const SHELL = [
  BASE,
  `${BASE}index.html`,
  `${BASE}manifest.webmanifest`,
  `${BASE}icons/icon.svg`,
  `${BASE}icons/icon-192.png`,
  `${BASE}icons/icon-512.png`,
  `${BASE}icons/maskable-512.png`,
  `${BASE}icons/apple-touch-icon.png`,
  `${BASE}icons/favicon-32.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      await Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

function isCacheableAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith(`${BASE}assets/`) ||
      url.pathname.startsWith(`${BASE}icons/`) ||
      url.pathname === `${BASE}manifest.webmanifest` ||
      /\.(?:js|css|woff2?|ttf|png|svg|webp|jpg|ico)$/.test(url.pathname))
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/api/' || url.pathname.startsWith('/api/')) return;
  if (!url.pathname.startsWith(BASE)) return;

  // App shell navigations: network first, fall back to cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          const cache = await caches.open(PRECACHE);
          cache.put(`${BASE}index.html`, fresh.clone()).catch(() => {});
          return fresh;
        } catch {
          const cache = await caches.open(PRECACHE);
          return (
            (await cache.match(`${BASE}index.html`)) ||
            (await cache.match(BASE)) ||
            new Response('<h1>INKWELL is offline</h1><p>Open the app once while online to install the offline shell. Your saved manuscripts remain on this device.</p>', {
              status: 200,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            })
          );
        }
      })(),
    );
    return;
  }

  // Static assets: cache first, then network, then remember.
  if (isCacheableAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
          return fresh;
        } catch {
          const shell = await caches.open(PRECACHE);
          const fallback = (await shell.match(request)) || (await shell.match(url.pathname));
          if (fallback) return fallback;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })(),
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

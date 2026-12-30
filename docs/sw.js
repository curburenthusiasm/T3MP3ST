// Bump this whenever the dashboard shell changes. The old cache-first v1 worker
// could keep serving an obsolete index.html after the server had been restarted.
const VERSION = 't3mp3st-ui-v2';
const CORE_ASSETS = [
  '/ui/',
  '/ui/index.html',
  '/ui/app-shell.js',
  '/ui/cve-vault.css',
  '/ui/cve-vault.js',
  '/ui/findings-sort.js',
  '/ui/sounds.js',
  '/ui/directions.js',
  '/ui/icon.svg',
  '/ui/manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!url.pathname.startsWith('/ui')) return;

  // Always check the network for the app shell so updated finding/provenance
  // handling is not hidden behind a stale cached dashboard. Keep an offline copy
  // as the fallback; immutable supporting assets can remain cache-first below.
  const isAppShell = request.mode === 'navigate' || url.pathname === '/ui/' || url.pathname === '/ui/index.html';
  if (isAppShell) {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) caches.open(VERSION).then((cache) => cache.put(request, response.clone())).catch(() => {});
        return response;
      }).catch(() => caches.match(request).then((cached) => cached || caches.match('/ui/index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
        return response;
      });
    }).catch(() => caches.match('/ui/index.html'))
  );
});

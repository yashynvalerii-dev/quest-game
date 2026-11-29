// Quest Game service worker: network first for the app shell, cache only as an offline fallback.
// Network-first keeps every phone on the newest build; Firebase reserved paths (/__/) always go to the network.
const CACHE_NAME = 'quest-game-b0015';
const APP_SHELL = [
  '/', '/index.html', '/style.css', '/app.js', '/version.js', '/i18n.js', '/locales/ru.js',
  '/organizer.js', '/constructor.js', '/cloud.js', '/diagnostics.js', '/quest/format.js', '/quest/edit.js', '/quest/nodered.js', '/quest/store.js', '/quest/remove.js',
  '/map/osm.js', '/map/labels.js', '/map/style.js', '/map/layer.js', '/map/areas.js', '/map/stack.js', '/map/text.js', '/map/textlayer.js', '/locales/ru-osm.js', '/locales/ru-plan.js', '/plan.js',
  '/vendor/gamegis-client.js',
  '/engine/v2.js', '/engine/arrival.js', '/engine/shape.js', '/engine/conditions.js', '/engine/game.js', '/engine/sync.js', '/engine/demo.js', '/engine/walker.js', '/engine/runner.js',
  '/ui/h.js', '/player/screen.js', '/player/map.js', '/player/mapdata.js', '/import.js', '/lab/lab.js', '/lab/report.js',
  '/manifest.json', '/icon.svg',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL.map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('quest-game-') && name !== CACHE_NAME) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__/') || url.pathname.startsWith('/downloads/')) return; // files to save, not the app
  const isShell = request.mode === 'navigate' || APP_SHELL.includes(url.pathname);
  if (!isShell) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request, {cache: 'no-store'});
      if (response.ok) cache.put(request.mode === 'navigate' ? '/index.html' : request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(request.mode === 'navigate' ? '/index.html' : request);
      if (cached) return cached;
      throw error;
    }
  })());
});

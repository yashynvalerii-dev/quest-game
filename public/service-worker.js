// Quest Game service worker: network first for the app shell, cache only as an offline fallback.
// Network-first keeps every phone on the newest build; Firebase reserved paths (/__/) always go to the network.
// During a game (Э2 step 4, public/offline/update.js) the app comes from the cache and a new version waits until
// the game ends: the page sends {type: 'qg-game', until}; the mark lives in the 'quest-game-flags' cache.
const CACHE_NAME = 'quest-game-b0224';
const APP_SHELL = [
  '/', '/index.html', '/style.css', '/app.js', '/version.js', '/i18n.js', '/locales/ru.js',
  '/organizer.js', '/constructor.js', '/cloud.js', '/diagnostics.js', '/quest/format.js', '/quest/edit.js', '/quest/nodered.js', '/quest/store.js', '/quest/remove.js',
  '/map/osm.js', '/map/labels.js', '/map/style.js', '/map/layer.js', '/map/areas.js', '/map/areaset.js', '/map/order.js', '/map/stack.js', '/map/text.js', '/map/textlayer.js', '/locales/ru-osm.js', '/locales/ru-plan.js', '/locales/ru-help.js', '/help.js', '/plan.js',
  '/vendor/gamegis-client.js',
  '/vendor/leaflet-plugins/fullscreen.js', '/vendor/leaflet-plugins/minimap.js', '/vendor/leaflet-plugins/polyline-decorator.js', '/vendor/leaflet-plugins/textpath.js',
  '/vendor/leaflet-plugins/fullscreen.css', '/vendor/leaflet-plugins/minimap.css', '/vendor/leaflet-plugins/images/toggle.svg',
  '/engine/v2.js', '/engine/logic.js', '/vendor/json-logic.js', '/engine/script.js', '/vendor/js-interpreter.js', '/vendor/codemirror/codemirror.js', '/engine/arrival.js', '/engine/shape.js', '/engine/conditions.js', '/engine/game.js', '/engine/hud.js', '/engine/fog.js', '/map/foglayer.js', '/engine/sync.js', '/engine/demo.js', '/engine/walker.js', '/engine/runner.js',
  '/offline/db.js', '/offline/pack.js', '/offline/update.js',
  '/editor/editor.js', '/editor/blocks.js', '/editor/analyze.js', '/editor/logic.js', '/editor/snapshot.js', '/editor/code-editor.js', '/editor/code-assist.js', '/editor/api-reference.js', '/editor/report-view.js', '/editor/place.js', '/editor/recipes.js', '/editor/library.js', '/engine/robot.js',
  '/play.js', '/ui/h.js', '/ui/sounds.js', '/engine/sounds.js', '/engine/dialog.js', '/engine/minigames.js', '/engine/robot-worker.js', '/editor/robot-run.js', '/player/minigame.js', '/player/theme.js', '/player/marks.js', '/player/marks-host.js', '/player/skin.js', '/player/last-game.js', '/player/boot.js', '/player/grid.js', '/catalog.js', '/world/around-me.js', '/world/around-me-ui.js', '/world/around-map.js', '/player/my-sounds.js', '/player/my-sounds-panel.js', '/vendor/latlon-geohash/latlon-geohash.js', '/vendor/suncalc/suncalc.js', '/minigame/tatham.html', '/minigame/tatham-host.js', '/vendor/puzzles/net.js', '/vendor/puzzles/net.wasm', '/engine/nav.js', '/party/team.js', '/ui/compass.js', '/vendor/inkjs/ink-full.js', '/ui/emoji.js', '/ui/emoji-map.js', '/editor/emoji-catalog.js', '/player/screen.js', '/player/map.js', '/player/mapdata.js', '/import.js', '/lab/lab.js', '/lab/report.js', '/lab/notes.js', '/player/fieldlog.js', '/player/cloudreport.js', '/player/layout.js', '/testers.js', '/player/devwalk.js', '/player/run.js', '/player/invites.js', '/player/hints.js', '/agreements.js', '/player/help.js', '/player/handbook.js', '/quest/revision.js', '/player/goals.js', '/player/trail.js', '/map/basemaps.js', '/map/ofm.js', '/vendor/vector-tile/vector-tile.js', '/vendor/vector-tile/pbf.js', '/vendor/vector-tile/point-geometry.js', '/lab/share.js',
  '/manifest.json', '/icon.svg',
];

const FLAGS = 'quest-game-flags';
const ASSETS = 'quest-game-assets'; // = public/ui/emoji.js ASSET_CACHE
// Libraries from CDNs by exact version (Leaflet, Geoman, Firebase SDK, QR, Blockly): the URL never changes its content,
// so the cache first, kept across app updates (Workbox CacheFirst for versioned CDN files). Without it a reload in the
// forest had the page from the cache but no map and no sign-in (field test 2026-12-30).
const LIBS = 'quest-game-libs';
const LIB_PREFIXES = ['https://unpkg.com/', 'https://www.gstatic.com/firebasejs/', 'https://cdn.jsdelivr.net/npm/'];
const isLib = href => LIB_PREFIXES.some(p => href.startsWith(p)) && /@?\d+\.\d+\.\d+/.test(href);
// Workbox NetworkFirst with networkTimeoutSeconds: in a weak network the app opens from the cache after this wait
const NETWORK_WAIT_MS = 3000;
const MARK = '/__qg/game-mark';
const markActive = (mark, now) => Boolean(mark && Number(mark.until) > now); // = public/offline/update.js
async function gameMark() {
  try { const r = await (await caches.open(FLAGS)).match(MARK); return r ? await r.json() : null; } catch { return null; }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL.map(url => new Request(url, {cache: 'reload'})));
    if (!markActive(await gameMark(), Date.now())) await self.skipWaiting(); // in a game: wait for its end
  })());
});

self.addEventListener('message', event => {
  const msg = event.data || {};
  if (msg.type === 'qg-game') {
    event.waitUntil(caches.open(FLAGS).then(c => c.put(MARK, new Response(JSON.stringify({until: Number(msg.until) || 0})))));
  } else if (msg.type === 'qg-skip-waiting') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      // only old app builds: the game-pack areas (quest-game-areas) and the game mark must survive an update
      if (/^quest-game-b\d+$/.test(name) && name !== CACHE_NAME) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// The cache key of a request. A navigation to an app route gets the app (/index.html) — the navigation fallback of a
// single-page app; a navigation to a page of its own in the shell (the mini-game page in its frame) gets that page,
// by its path (its query and hash only set the puzzle). As Workbox's NavigationRoute with a denylist. Before
// 2026-12-11 every navigation took /index.html: the mini-game frame showed the app during a game, and a frame loaded
// from the network was stored as /index.html.
function cacheKey(request, url) {
  if (request.mode !== 'navigate') return request;
  return url.pathname !== '/' && url.pathname !== '/index.html' && APP_SHELL.includes(url.pathname) ? url.pathname : '/index.html';
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.origin !== self.location.origin) {
    if (!isLib(request.url)) return;
    event.respondWith((async () => {
      const cache = await caches.open(LIBS);
      const cached = await cache.match(request.url);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok || response.type === 'opaque') cache.put(request.url, response.clone());
      return response;
    })());
    return;
  }
  if (url.pathname.startsWith('/__/') || url.pathname.startsWith('/downloads/')) return; // files to save, not the app
  // pictures of the free library (Fluent Emoji): they never change — the cache first, kept across app updates
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS);
      const cached = await cache.match(url.pathname);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) cache.put(url.pathname, response.clone());
      return response;
    })());
    return;
  }
  const isShell = request.mode === 'navigate' || APP_SHELL.includes(url.pathname);
  if (!isShell) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const key = cacheKey(request, url);
    if (markActive(await gameMark(), Date.now())) { // in a game: the version the game started with
      const cached = await cache.match(key);
      if (cached) return cached;
    }
    const network = fetch(request, {cache: 'no-store'}).then(response => {
      if (response.ok) cache.put(key, response.clone());
      return response;
    });
    network.catch(() => {}); // a lost race is not an error
    const cached = await cache.match(key);
    if (!cached) return network;
    // the network if it answers within NETWORK_WAIT_MS, else the cached copy (the fetch still refreshes the cache)
    const late = new Promise(resolve => setTimeout(() => resolve(null), NETWORK_WAIT_MS));
    try { return (await Promise.race([network, late])) || cached; } catch { return cached; }
  })());
});

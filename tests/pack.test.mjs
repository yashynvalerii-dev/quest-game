// Э2 step 4 «автономность»: the game pack, offline areas, the update guard and the service worker's game mark.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const {downloadArea, readPackedArea, packRecord, packFits, sizeText, cacheKeyOf} = await import('../public/offline/pack.js');
const {memoryStore, openStore} = await import('../public/offline/db.js');
const {createAreaSource} = await import('../public/map/areas.js');
const {createUpdateGuard, markActive, GAME_MARK_MS} = await import('../public/offline/update.js');

const area = {format: 'x', id: 'a1', bbox: {south: 1, west: 2, north: 1.01, east: 2.01}, elements: [
  {type: 'node', id: 1, lat: 1.005, lon: 2.005, tags: {amenity: 'bench', name: 'Скамья'}},
]};
const gz = gzipSync(Buffer.from(JSON.stringify(area)));
const sha = createHash('sha256').update(gz).digest('hex');
const entry = {id: 'a1', name: 'A1', path: 'full/a1.json.gz', sha256: sha, bbox: area.bbox};

function fakeCache() {
  const m = new Map();
  return {match: async k => (m.has(k) ? new Response(m.get(k)) : undefined), put: async (k, r) => { m.set(k, new Uint8Array(await r.arrayBuffer())); }, m};
}
const streamed = bytes => new Response(new ReadableStream({start(c) { for (let i = 0; i < bytes.length; i += 100) c.enqueue(bytes.slice(i, i + 100)); c.close(); }}),
  {headers: {'content-length': String(bytes.length)}});

test('sizes read like on the phone', () => {
  assert.equal(sizeText(1.84 * 1024 * 1024), '1,8 МБ');
  assert.equal(sizeText(640 * 1024), '640 КБ');
  assert.equal(sizeText(0), '');
});

test('download: progress, checksum, a bad mirror is skipped, the file is kept in the cache; then read without network', async () => {
  const cache = fakeCache();
  const seen = [];
  const fetchImpl = async url => (url.startsWith('https://bad/') ? new Response(new Uint8Array([1, 2, 3])) : streamed(new Uint8Array(gz)));
  const r = await downloadArea(entry, {mirrors: ['https://bad/', 'https://good/'], fetchImpl, cache, onProgress: p => seen.push(p)});
  assert.equal(r.bytes, gz.length);
  assert.ok(seen.length > 2 && seen.at(-1).done === gz.length && seen.at(-1).total === gz.length);
  assert.ok(seen.some(p => p.done > 0 && p.done < gz.length), 'progress in between');
  assert.ok(cache.m.has(cacheKeyOf(sha)));
  assert.deepEqual(await readPackedArea(entry, {cache}), area);
  // second time: from the cache, no network
  const again = await downloadArea(entry, {mirrors: ['https://good/'], fetchImpl: async () => { throw new Error('offline'); }, cache});
  assert.equal(again.cached, true);
  await assert.rejects(downloadArea(entry, {mirrors: ['https://bad/'], fetchImpl, cache: fakeCache()}), {code: 'pack/download'});
  await assert.rejects(readPackedArea(entry, {cache: fakeCache()}), {code: 'pack/missing'});
});

test('pack record: fits the same quest and area; a changed quest or area needs a new download', () => {
  const quest = {id: 'q1', nodes: [{id: 't1'}]};
  const rec = packRecord(quest, entry, gz.length, '0.13.0');
  assert.equal(rec.questId, 'q1'); assert.equal(rec.area.sha256, sha); assert.equal(rec.area.bytes, gz.length);
  assert.ok(packFits(rec, quest, entry));
  assert.ok(!packFits(rec, {...quest, title: 'x'}, entry));
  assert.ok(!packFits(rec, quest, {...entry, sha256: 'other'}));
  assert.ok(!packFits(null, quest, entry));
});

test('without a connection the areas come from downloaded packs', async () => {
  const packs = memoryStore();
  const cache = fakeCache();
  await cache.put(cacheKeyOf(sha), new Response(gz));
  await packs.set('q1', packRecord({id: 'q1'}, entry, gz.length, 'x'));
  const offline = createAreaSource({clientImpl: async () => { throw new Error('MANIFEST_UNAVAILABLE'); }, packs, cacheImpl: async () => cache});
  assert.deepEqual((await offline.list()).map(a => [a.id, a.offline]), [['a1', true]]);
  const built = await offline.load('a1');
  assert.equal(built.objects[0].tags.name, 'Скамья');
  const none = createAreaSource({clientImpl: async () => { throw new Error('MANIFEST_UNAVAILABLE'); }, packs: memoryStore()});
  await assert.rejects(none.list(), /MANIFEST_UNAVAILABLE/);
  assert.ok(openStore('packs', {idb: null}).get); // no IndexedDB → memory
});

test('update guard: the game mark is sent on start, renewed once a minute, cleared at the end; the waiting version is released', async () => {
  let t = 1000;
  const sent = [];
  let released = 0;
  const sw = {controller: {postMessage: m => sent.push(m)}, getRegistration: async () => ({waiting: {postMessage: m => { if (m.type === 'qg-skip-waiting') released++; }}})};
  const g = createUpdateGuard({sw, now: () => t});
  g.set(false); assert.equal(sent.length, 0);
  g.set(true); assert.deepEqual(sent, [{type: 'qg-game', until: 1000 + GAME_MARK_MS}]);
  t += 30000; g.set(true); assert.equal(sent.length, 1);
  t += 31000; g.set(true); assert.equal(sent.length, 2);
  g.set(false); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(sent.at(-1), {type: 'qg-game', until: 0}); assert.equal(released, 1);
  assert.ok(markActive({until: 5}, 4) && !markActive({until: 5}, 5) && !markActive(null, 0));
});

test('service worker: in a game the app comes from the cache and a new version waits; other caches survive an update', async () => {
  const src = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
  const stores = new Map();
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const k = r => new URL(typeof r === 'string' ? r : r.url ?? String(r), 'https://site').pathname; // as Cache does: by URL
    return {match: async r => m.get(k(r))?.clone(), put: async (r, res) => { m.set(k(r), res); }, addAll: async list => { for (const r of list) m.set(k(r), new Response(`cached ${k(r)}`)); }};
  };
  const listeners = {};
  let skipped = 0;
  const self = {addEventListener: (n, f) => { listeners[n] = f; }, skipWaiting: async () => { skipped++; }, clients: {claim: async () => {}}, location: {origin: 'https://site'}};
  const caches = {open, keys: async () => [...stores.keys()], delete: async n => stores.delete(n)};
  let network = 0;
  const ctx = {self, caches, Response, Request: class { constructor(u) { this.url = u; } }, URL, Date, JSON, Number, Boolean, setTimeout, Promise,
    fetch: async () => { network++; return new Response('fresh'); }};
  vm.runInNewContext(src, ctx);
  const wait = async ev => { await ev.p; };
  const event = (extra = {}) => { const ev = {...extra, waitUntil: p => { ev.p = p; }, respondWith: p => { ev.p = p; }}; return ev; };

  // not in a game: install switches on at once
  let ev = event(); listeners.install(ev); await wait(ev); assert.equal(skipped, 1);
  // a game starts: the mark is kept; a new install waits; the app comes from the cache
  ev = event({data: {type: 'qg-game', until: Date.now() + 60000}}); listeners.message(ev); await wait(ev);
  ev = event(); listeners.install(ev); await wait(ev); assert.equal(skipped, 1);
  ev = event({request: {method: 'GET', url: 'https://site/app.js', mode: 'cors'}}); listeners.fetch(ev);
  assert.match(await (await ev.p).text(), /^cached/); assert.equal(network, 0);
  // the game ends: network first again; the waiting version is released on request
  ev = event({data: {type: 'qg-game', until: 0}}); listeners.message(ev); await wait(ev);
  ev = event({request: {method: 'GET', url: 'https://site/app.js', mode: 'cors'}}); listeners.fetch(ev);
  assert.equal(await (await ev.p).text(), 'fresh');
  listeners.message(event({data: {type: 'qg-skip-waiting'}})); assert.equal(skipped, 2);
  // an update deletes only old app builds
  for (const n of ['quest-game-b0001', 'quest-game-areas', 'quest-game-flags']) await open(n);
  ev = event(); listeners.activate(ev); await wait(ev);
  assert.ok(!stores.has('quest-game-b0001') && stores.has('quest-game-areas') && stores.has('quest-game-flags'));
});

test('service worker: a slow network gives the cached app after the wait, a CDN library comes from its cache', async () => {
  const src = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8').replace('const NETWORK_WAIT_MS = 3000;', 'const NETWORK_WAIT_MS = 20;');
  const stores = new Map();
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const k = r => (typeof r === 'string' ? r : r.url);
    return {match: async r => m.get(k(r))?.clone(), put: async (r, res) => { m.set(k(r), res); }, addAll: async () => {}};
  };
  const listeners = {};
  const self = {addEventListener: (n, f) => { listeners[n] = f; }, skipWaiting: async () => {}, clients: {claim: async () => {}}, location: {origin: 'https://site'}};
  let calls = 0;
  const ctx = {self, caches: {open, keys: async () => [...stores.keys()], delete: async n => stores.delete(n)}, Response, URL, Date, JSON, Number, Boolean, setTimeout, Promise,
    fetch: async () => { calls++; return new Promise(r => setTimeout(() => r(new Response('slow')), 200)); }};
  vm.runInNewContext(src, ctx);
  const cacheName = src.match(/const CACHE_NAME = '([^']+)'/)[1];
  (await open(cacheName)).put('https://site/app.js', new Response('cached'));
  const ev = {respondWith: p => { ev.p = p; }, request: {method: 'GET', url: 'https://site/app.js', mode: 'cors'}};
  listeners.fetch(ev);
  assert.equal(await (await ev.p).text(), 'cached', 'no endless wait in the forest');
  (await open('quest-game-libs')).put('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', new Response('lib'));
  const lib = {respondWith: p => { lib.p = p; }, request: {method: 'GET', url: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', mode: 'no-cors'}};
  calls = 0; listeners.fetch(lib);
  assert.equal(await (await lib.p).text(), 'lib'); assert.equal(calls, 0);
});

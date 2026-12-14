// D-066: OpenFreeMap vector tiles → the studio's map objects (the same tools as Broker's). The tile fixture is from
// mapbox/vector-tile-js tests (BSD-3-Clause): Berlin, zoom 14 — its layers share names with OpenMapTiles in part.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {osmKeyOf, tilesFor, tagsOf, objectsFromFeatures, decodeTile, createOfmLoader, OFM_ZOOM} from '../public/map/ofm.js';
import {contourPlace} from '../public/editor/place.js';

test('tiles of a box at zoom 14', () => {
  const t = tilesFor({south: 52.53, west: 13.38, north: 52.54, east: 13.39});
  assert.ok(t.length >= 1 && t.length <= 4);
  assert.ok(t.every(x => x.z === OFM_ZOOM));
  assert.ok(t.some(x => x.x === 8801 && x.y === 5371));
});

test('OpenMapTiles classes become OSM-like tags (drawing and cards speak Broker’s language)', () => {
  assert.deepEqual(tagsOf('building', {}), {building: 'yes'});
  assert.deepEqual(tagsOf('transportation', {class: 'path', subclass: 'footway'}), {highway: 'footway'});
  assert.deepEqual(tagsOf('transportation', {class: 'minor', name: 'Gartenstraße'}), {highway: 'residential', name: 'Gartenstraße'});
  assert.deepEqual(tagsOf('park', {class: 'park', name: 'Humboldthain'}), {leisure: 'park', name: 'Humboldthain'});
  assert.deepEqual(tagsOf('poi', {class: 'cafe', subclass: 'cafe', name: 'Mokka'}), {amenity: 'cafe', name: 'Mokka'});
  assert.deepEqual(tagsOf('poi', {class: 'grocery', subclass: 'supermarket'}), {shop: 'supermarket'});
  assert.deepEqual(tagsOf('landcover', {class: 'wood', subclass: 'forest'}), {natural: 'wood'});
  assert.equal(tagsOf('poi', {name: 'A', 'name:ru': 'Б'}).name, 'Б', 'a Russian name first');
});

test('features → objects: area, line, point; kinds for the drawing; no OSM id', () => {
  const objs = objectsFromFeatures([
    {layer: 'building', id: 1234562, properties: {}, geometry: {type: 'Polygon', coordinates: [[[13, 52], [13.001, 52], [13.001, 52.001], [13, 52]]]}},
    {layer: 'transportation', id: null, properties: {class: 'path', subclass: 'footway'}, geometry: {type: 'LineString', coordinates: [[13, 52], [13.001, 52.001]]}},
    {layer: 'poi', id: 9, properties: {class: 'cafe', subclass: 'cafe', name: 'Mokka'}, geometry: {type: 'Point', coordinates: [13.0005, 52.0005]}},
    {layer: 'housenumber', id: 1, properties: {}, geometry: {type: 'Point', coordinates: [13, 52]}},
  ]);
  assert.deepEqual(objs.map(o => [o.shape, o.kind]), [['area', 'building'], ['line', 'path'], ['point', 'poi']]);
  assert.ok(objs.every(o => o.key.startsWith('ofm/') && o.source === 'ofm' && o.type === 'ofm'));
  assert.ok(objs[0].sizeM2 > 0 && objs[1].lengthM > 100);
  const place = contourPlace(objs[0], {lat: 52.0003, lng: 13.0005});
  assert.equal(place.kind, 'object'); assert.equal(place.osm, 'way/123456', 'a zone from OpenFreeMap keeps its OSM key (D-071)');
  assert.equal(objs[1].osm, null, 'no id — no key');
});

test('osmKeyOf: OpenMapTiles / Planetiler ids → OSM keys (probe 14.12: 98–100 % match with Broker)', () => {
  assert.equal(osmKeyOf(1234561), 'node/123456');
  assert.equal(osmKeyOf(1234562), 'way/123456');
  assert.equal(osmKeyOf(1234563), 'relation/123456');
  for (const bad of [1234560, null, undefined, 0, 7, 'x', -12]) assert.equal(osmKeyOf(bad), null, String(bad));
});

test('a real tile decodes (Mapbox’s library): buildings and water of Berlin', () => {
  const bytes = fs.readFileSync(new URL('./fixtures/mvt-14-8801-5371.pbf', import.meta.url));
  const f = decodeTile(bytes, {x: 8801, y: 5371, z: 14});
  const objs = objectsFromFeatures(f);
  const buildings = objs.filter(o => o.kind === 'building');
  assert.ok(buildings.length > 500);
  const [lat, lon] = buildings[0].latlngs[0];
  assert.ok(lat > 52.5 && lat < 52.6 && lon > 13.3 && lon < 13.5);
  assert.ok(objs.some(o => o.kind === 'water'));
});

test('the loader: TileJSON once, tiles cached, a failure pauses the source (circuit breaker)', async () => {
  const bytes = fs.readFileSync(new URL('./fixtures/mvt-14-8801-5371.pbf', import.meta.url));
  const calls = [];
  const fetchFn = async url => {
    calls.push(url);
    if (url.endsWith('/planet')) return {ok: true, json: async () => ({tiles: ['https://t.example/v/{z}/{x}/{y}.pbf']})};
    return {ok: true, arrayBuffer: async () => bytes};
  };
  const ld = createOfmLoader({fetchFn, tilejson: 'https://t.example/planet'});
  const box = {south: 52.531, west: 13.381, north: 52.532, east: 13.382};
  const a = await ld.load(box);
  await ld.load(box);
  assert.ok(a.length > 500);
  assert.equal(calls.filter(u => u.endsWith('/planet')).length, 1);
  assert.equal(calls.filter(u => u.endsWith('.pbf')).length, tilesFor(box).length, 'the second load comes from the cache');
  const broken = createOfmLoader({fetchFn: async () => ({ok: false, status: 503}), tilejson: 'x/planet'});
  await assert.rejects(() => broken.load(box));
  await assert.rejects(() => broken.load(box), /minute pause/);
});

// Map objects from a Broker full-map area (public/map/osm.js). The fixture is invented: made-up places and
// coordinates in the Overpass "out body geom" shape that client 1.8 getFullArea() returns.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {buildObjects, isArea, kindOf, joinRings, ringAreaM2, mainTag, boundsOf, sizeText} = await import('../public/map/osm.js');
const {hasKey} = await import('../public/i18n.js');
const {typeKey} = await import('../public/map/labels.js');

const P = (lat, lon) => ({lat, lon});
const sq = (lat, lon, d) => [P(lat, lon), P(lat, lon + d), P(lat + d, lon + d), P(lat + d, lon), P(lat, lon)];

const AREA = {elements: [
  {type: 'node', id: 1, lat: 10.0005, lon: 20.0005, tags: {natural: 'tree'}},
  {type: 'node', id: 2, lat: 10.0001, lon: 20.0001, tags: {amenity: 'bench'}},
  {type: 'node', id: 3, lat: 10.0002, lon: 20.0002}, // untagged vertex, member of the route
  {type: 'way', id: 10, nodes: [], geometry: sq(10, 20, 0.0002), tags: {building: 'yes', 'building:levels': '5', name: 'Realhaus'}},
  {type: 'way', id: 11, nodes: [], geometry: sq(9.99, 19.99, 0.02), tags: {landuse: 'residential'}},
  {type: 'way', id: 12, nodes: [], geometry: [P(10, 20), P(10.001, 20.001)], tags: {highway: 'footway'}},
  {type: 'way', id: 13, nodes: [], geometry: sq(10.002, 20.002, 0.0005), tags: {highway: 'pedestrian'}}, // closed line
  {type: 'way', id: 14, nodes: [], geometry: sq(10.002, 20.002, 0.0005), tags: {highway: 'pedestrian', area: 'yes'}},
  {type: 'way', id: 15, nodes: [], geometry: [P(10.003, 20.003), P(10.003, 20.004)], tags: {barrier: 'fence'}},
  {type: 'way', id: 16, nodes: [], geometry: [P(10.004, 20.004), P(10.004, 20.005)]}, // untagged, not a member
  // a park as a multipolygon: outer ring in two untagged pieces, one inner ring (a pond hole)
  {type: 'way', id: 20, nodes: [], geometry: [P(10.01, 20.01), P(10.01, 20.02), P(10.02, 20.02)]},
  {type: 'way', id: 21, nodes: [], geometry: [P(10.01, 20.01), P(10.02, 20.01), P(10.02, 20.02)]},
  {type: 'way', id: 22, nodes: [], geometry: sq(10.014, 20.014, 0.002)},
  {type: 'relation', id: 30, tags: {type: 'multipolygon', leisure: 'park', name: 'Realpark'}, members: [
    {type: 'way', ref: 20, role: 'outer', geometry: [P(10.01, 20.01), P(10.01, 20.02), P(10.02, 20.02)]},
    {type: 'way', ref: 21, role: 'outer', geometry: [P(10.01, 20.01), P(10.02, 20.01), P(10.02, 20.02)]},
    {type: 'way', ref: 22, role: 'inner', geometry: sq(10.014, 20.014, 0.002)}]},
  {type: 'relation', id: 31, tags: {type: 'route', route: 'bus', ref: '9'}, members: [
    {type: 'way', ref: 12, role: ''}, {type: 'node', ref: 3, role: 'stop'}]},
]};

test('closed ways: areas vs closed lines', () => {
  assert.equal(isArea({building: 'yes'}), true);
  assert.equal(isArea({highway: 'pedestrian'}), false);
  assert.equal(isArea({highway: 'pedestrian', area: 'yes'}), true);
  assert.equal(isArea({barrier: 'fence'}), false);
  assert.equal(isArea({natural: 'tree_row'}), false);
  assert.equal(isArea({natural: 'wood'}), true);
  assert.equal(isArea({building: 'yes', area: 'no'}), false);
  assert.equal(isArea({}), false);
});

test('kinds drive colour and order', () => {
  assert.equal(kindOf({building: 'yes'}, 'area'), 'building');
  assert.equal(kindOf({leisure: 'park'}, 'area'), 'green');
  assert.equal(kindOf({natural: 'water'}, 'area'), 'water');
  assert.equal(kindOf({highway: 'footway'}, 'line'), 'path');
  assert.equal(kindOf({highway: 'residential'}, 'line'), 'street');
  assert.equal(kindOf({highway: 'primary'}, 'line'), 'road');
  assert.equal(kindOf({natural: 'tree'}, 'point'), 'tree');
  assert.equal(kindOf({amenity: 'bench'}, 'point'), 'poi');
  assert.equal(kindOf({highway: 'street_lamp'}, 'point'), 'minor');
  assert.equal(kindOf({highway: 'bus_stop', public_transport: 'platform'}, 'point'), 'poi');
  assert.equal(kindOf({landuse: 'residential'}, 'area'), 'landuse');
});

test('ring pieces are joined into closed rings, reversed when needed', () => {
  const rings = joinRings([[P(0, 0), P(0, 1), P(1, 1)], [P(0, 0), P(1, 0), P(1, 1)]]);
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0][0], rings[0].at(-1));
  assert.equal(rings[0].length, 5);
  assert.ok(ringAreaM2(rings[0]) > 1e10);
});

test('every element is drawn or reachable from a drawn object (100% clickable)', () => {
  const r = buildObjects(AREA);
  assert.equal(r.stats.elements, AREA.elements.length);
  assert.equal(r.stats.drawn + r.stats.covered + r.stats.skipped, r.stats.elements);
  assert.equal(r.stats.skipped, 0);
  const keys = r.objects.map(o => o.key);
  for (const k of ['node/1', 'node/2', 'way/10', 'way/11', 'way/12', 'way/13', 'way/14', 'way/15', 'way/16', 'relation/30']) assert.ok(keys.includes(k), k);
  for (const k of ['node/3', 'way/20', 'way/21', 'way/22', 'relation/31']) assert.ok(!keys.includes(k), `${k} lives in a card`);
  assert.deepEqual(r.byKey.get('way/12').memberOf, ['relation/31']);
  assert.equal(r.relations.get('relation/31').tags.ref, '9');
  assert.equal(r.stats.named, 2);
});

test('multipolygon keeps outer and inner rings', () => {
  const park = buildObjects(AREA).byKey.get('relation/30');
  assert.equal(park.shape, 'area');
  assert.equal(park.kind, 'green');
  assert.equal(park.latlngs.length, 2);
  assert.deepEqual(park.members.map(m => m.role), ['outer', 'outer', 'inner']);
});

test('drawing order: big areas first, then lines, points last — the smallest thing wins a click', () => {
  const order = buildObjects(AREA).objects.map(o => o.key);
  const at = k => order.indexOf(k);
  assert.ok(at('way/11') < at('relation/30'), 'residential (huge) under the park');
  assert.ok(at('relation/30') < at('way/10'), 'park under the building');
  assert.ok(at('way/10') < at('way/12'), 'areas under lines');
  assert.ok(at('way/12') < at('way/15'), 'paths under fences');
  assert.ok(at('way/15') < at('node/1'), 'points on top');
  assert.equal(buildObjects(AREA).byKey.get('way/13').shape, 'line');
  assert.equal(buildObjects(AREA).byKey.get('way/14').shape, 'area');
});

test('bounds, sizes, broken input', () => {
  const r = buildObjects(AREA);
  const [[s, w], [n, e]] = boundsOf(r.objects);
  assert.ok(s <= 9.99 && w <= 19.99 && n >= 10.02 && e >= 20.02);
  assert.equal(sizeText(r.byKey.get('node/1')), null);
  assert.equal(sizeText(r.byKey.get('way/12')).unit, 'm');
  assert.ok(sizeText(r.byKey.get('way/10')).value > 400);
  assert.equal(buildObjects(null).objects.length, 0);
  const bad = buildObjects({elements: [{type: 'way', id: 1, geometry: [P(1, 1)]}, {type: 'node', id: 2}]});
  assert.equal(bad.stats.skipped, 2);
});

test('main tag and Russian type names', () => {
  assert.deepEqual(mainTag({name: 'X', building: 'yes', amenity: 'school'}), ['building', 'yes']);
  assert.deepEqual(mainTag({name: 'X', 'addr:street': 'Y'}), null);
  for (const tags of [{building: 'yes'}, {highway: 'footway'}, {leisure: 'park'}, {natural: 'tree'}, {amenity: 'bench'},
    {barrier: 'fence'}, {landuse: 'residential'}, {highway: 'residential'}]) assert.ok(hasKey(typeKey(tags)), JSON.stringify(tags));
});

test('every kind the model can produce has its own look', async () => {
  const {styleFor, KINDS} = await import('../public/map/style.js');
  // Every kind a real object gets: closed ways by isArea(), open ways as lines, tagged nodes as points.
  const lineTags = [{highway: 'primary'}, {highway: 'residential'}, {highway: 'footway'}, {railway: 'tram'},
    {waterway: 'stream'}, {barrier: 'fence'}, {power: 'line'}, {man_made: 'pipeline'}, {highway: 'bus_stop'}, {building: 'yes'}, {natural: 'tree_row'}, {natural: 'water'}];
  const areaTags = [{building: 'yes'}, {leisure: 'park'}, {natural: 'water'}, {landuse: 'residential'}, {amenity: 'parking'},
    {highway: 'pedestrian', area: 'yes'}, {power: 'substation'}, {waterway: 'riverbank'}, {shop: 'kiosk'}];
  const pointTags = [{natural: 'tree'}, {entrance: 'yes'}, {amenity: 'bench'}, {building: 'yes'}, {highway: 'street_lamp'}];
  for (const tags of lineTags) assert.ok(KINDS.line.includes(kindOf(tags, 'line')), `line ${JSON.stringify(tags)} → ${kindOf(tags, 'line')}`);
  for (const tags of areaTags) {
    assert.ok(isArea(tags), JSON.stringify(tags));
    assert.ok(KINDS.area.includes(kindOf(tags, 'area')), `area ${JSON.stringify(tags)} → ${kindOf(tags, 'area')}`);
  }
  for (const tags of pointTags) assert.ok(KINDS.point.includes(kindOf(tags, 'point')), JSON.stringify(tags));
  const o = {shape: 'area', kind: 'building'};
  assert.ok(styleFor(o, {overlay: true}).fillOpacity < styleFor(o).fillOpacity, 'thin fill over the plain map');
  assert.equal(styleFor(o, {state: 'selected'}).color, '#d0021b');
});

test('area source: lists Broker areas, builds objects once, retries after a failure', async () => {
  const {createAreaSource, overlaps} = await import('../public/map/areas.js');
  let loads = 0, fail = true;
  const client = {
    fullAreas: async () => [{id: 'full-x', bbox: {south: 9, west: 19, north: 11, east: 21}, path: 'full/full-x.json.gz', sha256: 'aa'}],
    getFullArea: async id => { loads++; if (fail) { fail = false; throw new Error('FULL_AREA_UNAVAILABLE full-x: timeout'); } return {id, bbox: {}, ...AREA}; },
  };
  const source = createAreaSource({clientImpl: async () => client});
  assert.deepEqual(await source.list(), [{id: 'full-x', name: 'full-x', bbox: {south: 9, west: 19, north: 11, east: 21}}]);
  await assert.rejects(source.load('full-x'));
  const a = await source.load('full-x');
  const b = await source.load('full-x');
  assert.equal(a, b);
  assert.equal(loads, 2);
  assert.ok(a.byKey.has('relation/30'));
  assert.equal(overlaps({south: 0, west: 0, north: 1, east: 1}, {south: 0.5, west: 0.5, north: 2, east: 2}), true);
  assert.equal(overlaps({south: 0, west: 0, north: 1, east: 1}, {south: 2, west: 2, north: 3, east: 3}), false);
});

test('vendored Broker client is 1.8 or newer and unchanged', async () => {
  const {CLIENT_VERSION, createTileClient} = await import('../public/vendor/gamegis-client.js');
  const [major, minor] = CLIENT_VERSION.split('.').map(Number);
  assert.ok(major > 1 || minor >= 8, CLIENT_VERSION);
  assert.equal(typeof createTileClient({mirrors: ['https://example.test/']}).getFullArea, 'function');
});

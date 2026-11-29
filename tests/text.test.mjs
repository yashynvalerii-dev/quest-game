import test from 'node:test';
import assert from 'node:assert/strict';
import {insidePoint, realTexts, gameTexts, placeTexts, overlap, TEXT_ZOOM} from '../public/map/text.js';

// A flat test world: 1e-4 degree = 10 px, no rotation.
const view = (zoom, extra = {}) => ({zoom, w: 800, h: 600, toPx: ([lat, lon]) => [(lon - 11) * 1e5, (50.006 - lat) * 1e5],
  width: t => t.length * 7, height: () => 14, ...extra});
const ring = (lat, lon, d) => [[lat, lon], [lat + d, lon], [lat + d, lon + d], [lat, lon + d], [lat, lon]];

test('insidePoint stays inside an L-shaped building', () => {
  const L = [[0, 0], [0, 10], [2, 10], [2, 2], [10, 2], [10, 0], [0, 0]];
  const [y, x] = insidePoint([L]);
  assert.ok((y >= 0 && y <= 2 && x >= 0 && x <= 10) || (x >= 0 && x <= 2 && y >= 0 && y <= 10), `${y},${x}`);
  const [cy, cx] = insidePoint([ring(0, 0, 4)]);
  assert.ok(Math.abs(cy - 2) < 0.5 && Math.abs(cx - 2) < 0.5);
});

const objects = [
  {key: 'way/1', type: 'way', shape: 'line', tags: {highway: 'residential', name: 'Lange Straße'}, latlngs: [[50.003, 11.0005], [50.003, 11.006]], lengthM: 400},
  {key: 'way/2', type: 'way', shape: 'area', tags: {building: 'yes', name: 'Rathaus'}, latlngs: ring(50.001, 11.001, 0.0004), sizeM2: 1200},
  {key: 'way/3', type: 'way', shape: 'area', tags: {building: 'yes', 'addr:housenumber': '12'}, latlngs: ring(50.0045, 11.004, 0.0002), sizeM2: 300},
  {key: 'way/4', type: 'way', shape: 'area', tags: {leisure: 'park', name: 'Stadtpark'}, latlngs: ring(50.0045, 11.001, 0.001), sizeM2: 9000},
  {key: 'way/5', type: 'way', shape: 'line', tags: {barrier: 'fence', name: 'Zaun'}, latlngs: [[50.002, 11.0], [50.002, 11.001]], lengthM: 70},
];

test('realTexts: streets along the line, places at a point inside, house numbers; bigger places first', () => {
  const r = realTexts(objects);
  assert.deepEqual(r.map(x => [x.kind, x.text]), [['street', 'Lange Straße'], ['place', 'Stadtpark'], ['place', 'Rathaus'], ['house', '12']]);
  assert.ok(r[0].path && !r[0].at);
  assert.ok(r[1].at);
});

test('gameTexts: labels at their spot, names on their object; an object not loaded is skipped', () => {
  const byKey = new Map(objects.map(o => [o.key, o]));
  const quest = {labels: [{lat: 50.002, lon: 11.003, text: 'Здесь клад'}],
    names: [{osm: 'way/2', name: 'Замок'}, {osm: 'way/1', name: 'Дорога лис'}, {osm: 'way/999', name: 'Нет'}]};
  const g = gameTexts(quest, byKey);
  assert.deepEqual(g.map(x => [x.kind, x.text, Boolean(x.path)]), [['label', 'Здесь клад', false], ['game', 'Замок', false], ['game', 'Дорога лис', true]]);
  assert.deepEqual(gameTexts({}, byKey), []);
});

test('placeTexts: zoom thresholds — game texts always, streets and places from the middle zoom, houses close', () => {
  const byKey = new Map(objects.map(o => [o.key, o]));
  const all = [...gameTexts({labels: [{lat: 50.0055, lon: 11.0065, text: 'Старт'}]}, byKey), ...realTexts(objects)];
  const kinds = z => placeTexts(all, view(z)).map(p => p.kind).sort();
  assert.deepEqual(kinds(14), ['label']);
  assert.deepEqual(kinds(TEXT_ZOOM.street), ['label', 'place', 'place', 'street']);
  assert.deepEqual(kinds(TEXT_ZOOM.house), ['house', 'label', 'place', 'place', 'street']);
  assert.deepEqual(placeTexts(all, view(18, {real: false})).map(p => p.kind), ['label']);
});

test('placeTexts: a game name replaces the real name of its object', () => {
  const byKey = new Map(objects.map(o => [o.key, o]));
  const placed = placeTexts([...gameTexts({names: [{osm: 'way/2', name: 'Замок'}]}, byKey), ...realTexts(objects)], view(18));
  assert.ok(placed.some(p => p.text === 'Замок' && p.kind === 'game'));
  assert.ok(!placed.some(p => p.text === 'Rathaus'));
});

test('placeTexts: nothing overlaps; game texts win the spot', () => {
  // three texts at the same spot: the game label stays at the centre, the place name moves aside or drops
  const at = [50.003, 11.003];
  const cands = [
    {key: 'way/8', kind: 'place', text: 'Marktplatz', at, size: 100},
    {key: 'way/9', kind: 'house', text: '7', at, size: 0},
    {kind: 'label', text: 'Тайник', at},
  ];
  const placed = placeTexts(cands, view(18));
  const label = placed.find(p => p.text === 'Тайник');
  const [x, y] = view(18).toPx(at);
  assert.equal(label.x, x); assert.equal(label.y, y);
  const boxes = placed.map(p => ({x: p.x, y: p.y, hw: p.text.length * 3.5 + 2, hh: 8, a: p.angle}));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${placed[i].text} × ${placed[j].text}`);
});

test('placeTexts: a street name goes along the street, upright, and only where it fits', () => {
  const diag = {key: 'way/7', kind: 'street', text: 'Gasse', path: [[50.005, 11.001], [50.001, 11.005]]};
  const [p] = placeTexts([diag], view(17));
  assert.ok(Math.abs(Math.abs(p.angle) - Math.PI / 4) < 1e-6 && Math.abs(p.angle) <= Math.PI / 2);
  const short = {key: 'way/6', kind: 'street', text: 'Sehr lange Straßenbezeichnung', path: [[50.003, 11.003], [50.003, 11.0032]]};
  assert.deepEqual(placeTexts([short], view(17)), []);
  // the same name twice close by — once
  const twin = {...diag, key: 'way/70', path: [[50.0049, 11.0011], [50.0009, 11.0051]]};
  assert.equal(placeTexts([diag, twin], view(17)).length, 1);
});

test('placeTexts: real names keep clear of task pins; off-screen texts are skipped', () => {
  const at = [50.003, 11.003];
  const [x, y] = view(18).toPx(at);
  const pin = {x, y: y - 17, hw: 17, hh: 17, a: 0, game: true};
  const placed = placeTexts([{key: 'a', kind: 'place', text: 'Brunnen', at, size: 1}], view(18, {obstacles: [pin]}));
  assert.ok(placed.length === 1 && !overlap({x: placed[0].x, y: placed[0].y, hw: 26, hh: 8, a: 0}, pin));
  assert.deepEqual(placeTexts([{kind: 'label', text: 'Далеко', at: [49.9, 10.9]}], view(18)), []);
});

test('overlap: rotated boxes', () => {
  assert.ok(overlap({x: 0, y: 0, hw: 10, hh: 2, a: 0}, {x: 5, y: 0, hw: 10, hh: 2, a: 0}));
  assert.ok(!overlap({x: 0, y: 0, hw: 10, hh: 2, a: 0}, {x: 0, y: 10, hw: 10, hh: 2, a: 0}));
  assert.ok(overlap({x: 0, y: 0, hw: 10, hh: 2, a: 0}, {x: 0, y: 5, hw: 10, hh: 2, a: Math.PI / 2}));
  assert.ok(!overlap({x: 0, y: 0, hw: 10, hh: 1, a: Math.PI / 4}, {x: 8, y: -8, hw: 10, hh: 1, a: Math.PI / 4}));
});

test('placeTexts: a street split into short OSM segments still gets its name when the stretch is straight', () => {
  const path = [0, 1, 2, 3, 4, 5, 6].map(i => [50.003, 11.001 + i * 0.0003]); // 30 px segments in a row
  const [p] = placeTexts([{key: 'way/11', kind: 'street', text: 'Johannesstraße', path}], view(17));
  assert.ok(p && Math.abs(p.angle) < 1e-9, JSON.stringify(p));
  const bent = [[50.003, 11.001], [50.003, 11.0013], [50.0033, 11.0013], [50.0033, 11.0016]]; // zig-zag: no stretch holds it
  assert.deepEqual(placeTexts([{key: 'way/12', kind: 'street', text: 'Johannesstraße', path: bent}], view(17)), []);
});

test('placeTexts: a row of places with one name — once nearby; a real name cut by the map edge — not drawn', () => {
  const stop = (k, lon) => ({key: k, kind: 'place', text: 'Eislebener Straße', at: [50.003, lon], size: 0});
  assert.equal(placeTexts([stop('n1', 11.002), stop('n2', 11.0026), stop('n3', 11.007)], view(18)).length, 2);
  const [edge] = placeTexts([{key: 'n4', kind: 'place', text: 'Johannesplatzkäfer', at: [50.003, 11.0001]}], view(18));
  assert.ok(edge.x - 18 * 3.5 >= 0, 'moved inside, to the right of its spot'); // drawn whole
  assert.deepEqual(placeTexts([{key: 'n5', kind: 'place', text: 'X'.repeat(130), at: [50.003, 11.004]}], view(18)), []); // wider than the map
  assert.equal(placeTexts([{kind: 'label', text: 'Johannesplatzkäfer', at: [50.003, 11.0001]}], view(18)).length, 1);
});

// «По контуру» in the studio: a task place from a Broker map object (public/editor/place.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {objectShape, contourPlace, circlePlace} from '../public/editor/place.js';
import {validateQuest} from '../public/quest/format.js';
import {createQuest, addTask, updateTask, addActivity} from '../public/quest/edit.js';
import {byContour, zoneDistance} from '../public/engine/arrival.js';

const ring = [[50, 10], [50, 10.001], [50.001, 10.001], [50.001, 10], [50, 10]];
const building = {key: 'way/1', shape: 'area', latlngs: ring};
const park = {key: 'relation/2', shape: 'area', latlngs: [ring, [[50.0003, 10.0003], [50.0003, 10.0006], [50.0006, 10.0006], [50.0003, 10.0003]]]};
const street = {key: 'way/3', shape: 'line', latlngs: [[50, 10], [50, 10.002], [50.001, 10.003]]};
const bench = {key: 'node/4', shape: 'point', latlngs: [50, 10]};

test('areas, multipolygons and lines get a form; points do not', () => {
  assert.deepEqual(objectShape(building), {type: 'area', rings: [ring]});
  assert.equal(objectShape(park).rings.length, 2);
  assert.deepEqual(objectShape(street), {type: 'line', path: street.latlngs});
  assert.equal(objectShape(bench), null);
  assert.equal(contourPlace(bench, {lat: 50, lng: 10}), null);
});

test('a huge outline is thinned to the format limit', () => {
  const big = Array.from({length: 5000}, (_, i) => [50 + Math.sin(i / 800) / 1000, 10 + Math.cos(i / 800) / 1000]);
  big.push(big[0]);
  const rings = Array.from({length: 8}, () => big);
  const sh = objectShape({key: 'relation/9', shape: 'area', latlngs: rings});
  assert.ok(sh.rings.reduce((s, r) => s + r.length, 0) <= 2000);
});

test('a contour task is valid, counts by the form, and goes back to a circle', () => {
  let q = addActivity(createQuest('k', 'q-k'), 'Прогулка').quest;
  const r = addTask(q, {lat: 50.0005, lon: 10.0005}, 'a1');
  q = updateTask(r.quest, r.id, {title: 'Дом', text: 'Найди дом', place: contourPlace(building, {lat: 50.0005, lng: 10.0005})});
  const tk = q.nodes.find(n => n.id === r.id);
  assert.equal(tk.place.kind, 'object');
  assert.equal(tk.place.osm, 'way/1');
  assert.ok(byContour(tk.place));
  assert.equal(zoneDistance(tk.place, {lat: 50.0009, lon: 10.0009}), 0); // inside the building, far from the marker
  assert.ok(!validateQuest(q).issues.some(i => i.level === 'error' && i.node === r.id), JSON.stringify(validateQuest(q).issues));
  q = updateTask(q, r.id, {place: circlePlace(tk.place)});
  const back = q.nodes.find(n => n.id === r.id).place;
  assert.equal(back.kind, 'circle');
  assert.equal(back.shape, undefined);
  assert.equal(back.lat, 50.0005);
});

test('shapes drawn on the map (K3.2): a polygon closes itself and stands at its middle; a circle is clamped', async () => {
  const {drawnArea, drawnCircle} = await import('../public/editor/place.js');
  const a = drawnArea([[50, 10], [50, 10.002], [50.002, 10.002], [50.002, 10]]);
  assert.equal(a.kind, 'object');
  assert.deepEqual(a.shape.rings[0].at(-1), [50, 10]);
  assert.equal(a.shape.rings[0].length, 5);
  assert.deepEqual([a.lat, a.lon], [50.001, 10.001]);
  assert.equal(drawnArea([[50, 10], [50, 11]]), null);
  assert.deepEqual(drawnCircle(50.1234567, 10, 2000.4), {kind: 'circle', lat: 50.123457, lon: 10, radiusM: 1000, osm: undefined, shape: undefined});
  assert.equal(drawnCircle(50, 10, 0.2).radiusM, 1);
});

test('a selected zone moved to a point keeps its radius; from a contour it becomes a default circle (owner 14.12)', async () => {
  const {placeAtPoint} = await import('../public/editor/place.js');
  const {ZONE_DEFAULTS} = await import('../public/quest/format.js');
  const circle = {kind: 'circle', lat: 1, lon: 2, radiusM: 3, playerRadiusM: 10, exitBufferPct: 15};
  assert.deepEqual(placeAtPoint(circle, {lat: 5, lon: 6}), {...ZONE_DEFAULTS, kind: 'circle', lat: 5, lon: 6, radiusM: 3, playerRadiusM: 10, exitBufferPct: 15});
  const contour = {kind: 'object', shape: {type: 'area', rings: [[[0, 0], [0, 1], [1, 1], [0, 0]]]}, playerRadiusM: 15, osm: 'way/1'};
  const p = placeAtPoint(contour, {lat: 5, lon: 6});
  assert.equal(p.kind, 'circle'); assert.equal(p.radiusM, ZONE_DEFAULTS.radiusM);
  assert.equal('shape' in p || 'osm' in p, false);
});

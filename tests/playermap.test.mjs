import test from 'node:test';
import assert from 'node:assert/strict';
import {playerPlaces, loadMapSettings, saveMapSettings, SIZES} from '../public/player/mapdata.js';

const place = {kind: 'circle', lat: 50.98, lon: 11.03, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = {nodes: [
  {id: 'a', type: 'task', title: 'Камень', show: {mode: 'map-point'}, place},
  {id: 'b', type: 'task', title: 'Секрет', show: {mode: 'text'}, place},
  {id: 'c', type: 'task', title: 'Далеко', show: {mode: 'distance'}, place},
  {id: 'd', type: 'task', title: 'Пройдено', show: {mode: 'map-point'}, place},
  {id: 'f', type: 'task', title: 'Было тайно', show: {mode: 'text'}, place},
]};
const item = (id, show, extra = {}) => ({kind: 'task', id, title: id, show, place, ...extra});

test('player map: current tasks by «по пути видно», done grey, secret places never', () => {
  const view = {items: [item('a', 'map-point'), item('b', 'text'), item('c', 'distance'), {kind: 'choice', id: 'x'}]};
  const state = {done: {d: {}, f: {}}};
  assert.deepEqual(playerPlaces(quest, view, state).map(p => [p.id, p.status]), [['a', 'active'], ['d', 'done']]);
  assert.deepEqual(playerPlaces(quest, {items: []}, {done: {}}), []);
});

const memory = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v))}; };

test('player map settings: defaults, kept on the phone, never both maps off, bad data ignored (D-063)', () => {
  const st = memory();
  const d = loadMapSettings(st);
  assert.equal(d.base, 'osm'); assert.equal(d.objects, true); assert.equal(d.names, true); assert.equal(d.size, 'normal');
  assert.equal(d.wake, true); assert.equal(d.refollow, 0); assert.equal(d.trail.on, false);
  assert.deepEqual(Object.values(d.buttons), [true, true, true, true, true, true]);
  saveMapSettings({...d, base: 'sat', names: false, size: 'large', refollow: 30, buttons: {...d.buttons, zoom: false}, trail: {...d.trail, on: true, tail: 60}}, st);
  const s2 = loadMapSettings(st);
  assert.equal(s2.base, 'sat'); assert.equal(s2.size, 'large'); assert.equal(s2.refollow, 30); assert.equal(s2.buttons.zoom, false);
  assert.equal(s2.trail.on, true); assert.equal(s2.trail.tail, 60);
  saveMapSettings({base: 'none', objects: false, size: 'huge', refollow: 7, trail: {tail: 999, colour: 'red'}}, st);
  const s3 = loadMapSettings(st);
  assert.equal(s3.objects, true, 'no picture and no objects → our map comes back');
  assert.equal(s3.size, 'normal'); assert.equal(s3.refollow, 0); assert.equal(s3.trail.tail, 30); assert.equal(s3.trail.colour, '#7048e8');
  saveMapSettings({osm: false, objects: true}, st);
  assert.equal(loadMapSettings(st).base, 'none', 'the old «no OSM» setting is kept');
  st.setItem('qg.player.map', '{broken');
  assert.equal(loadMapSettings(st).size, 'normal');
  assert.equal(loadMapSettings(null).base, 'osm');
  assert.ok(SIZES.small < SIZES.normal && SIZES.normal < SIZES.large);
});

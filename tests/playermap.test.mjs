import test from 'node:test';
import assert from 'node:assert/strict';
import {playerPlaces, loadMapSettings, saveMapSettings, SIZES} from '../public/player/mapdata.js';

const place = {kind: 'circle', lat: 50.98, lon: 11.03, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = {nodes: [
  {id: 'a', type: 'task', title: 'Камень', show: {mode: 'map-point'}, place},
  {id: 'b', type: 'task', title: 'Секрет', show: {mode: 'text'}, place},
  {id: 'c', type: 'task', title: 'Далеко', show: {mode: 'distance'}, place},
  {id: 'd', type: 'task', title: 'Пройдено', show: {mode: 'map-point'}, place},
  {id: 'e', type: 'task', title: 'Тайник', hidden: true, show: {mode: 'map-point'}, place},
  {id: 'f', type: 'task', title: 'Было тайно', show: {mode: 'text'}, place},
]};
const item = (id, show, extra = {}) => ({kind: 'task', id, title: id, show, place, ...extra});

test('player map: current tasks by «по пути видно», done grey, eggs and secret places never', () => {
  const view = {items: [item('a', 'map-point'), item('b', 'text'), item('c', 'distance'), item('e', 'map-point', {hidden: true}), {kind: 'choice', id: 'x'}]};
  const state = {done: {d: {}, f: {}, e: {}}};
  assert.deepEqual(playerPlaces(quest, view, state).map(p => [p.id, p.status]), [['a', 'active'], ['d', 'done']]);
  assert.deepEqual(playerPlaces(quest, {items: []}, {done: {}}), []);
});

const memory = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v))}; };

test('player map settings: defaults, kept on the phone, never both maps off, bad data ignored', () => {
  const st = memory();
  assert.deepEqual(loadMapSettings(st), {osm: true, objects: true, names: true, size: 'normal'});
  saveMapSettings({osm: false, objects: true, names: false, size: 'large'}, st);
  assert.deepEqual(loadMapSettings(st), {osm: false, objects: true, names: false, size: 'large'});
  saveMapSettings({osm: false, objects: false, names: true, size: 'huge'}, st);
  assert.deepEqual(loadMapSettings(st), {osm: false, objects: true, names: true, size: 'normal'});
  st.setItem('qg.player.map', '{broken');
  assert.equal(loadMapSettings(st).size, 'normal');
  assert.equal(loadMapSettings(null).osm, true);
  assert.ok(SIZES.small < SIZES.normal && SIZES.normal < SIZES.large);
});

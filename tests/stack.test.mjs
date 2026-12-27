// Photoshop-style layer stack of the constructor map (public/map/stack.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {normalizeStack, moveLayer, setLayer, zIndexes, taskLayer} = await import('../public/map/stack.js');
const ids = stack => stack.map(e => e.id);

test('default order, top first: tasks (the last on top), zones, route, ofm (hidden), objects, grid (hidden), base', () => {
  assert.deepEqual(ids(normalizeStack(null, ['t1', 't2'])), ['task:t2', 'task:t1', 'zones', 'route', 'ofm', 'objects', 'grid', 'base']);
  assert.equal(normalizeStack(null, []).find(e => e.id === 'grid').visible, false, 'the Geohash grid (D-105) is off until switched on');
  assert.equal(normalizeStack(null, []).find(e => e.id === 'ofm').visible, false, 'OpenFreeMap (D-066) is off until switched on');
  assert.deepEqual(normalizeStack([], [])[0], {id: 'zones', visible: true, opacity: 1});
});

test('a saved stack keeps its order; deleted tasks go, new tasks appear above the top task', () => {
  const saved = [{id: 'objects', visible: false, opacity: 0.5}, {id: 'task:t2'}, {id: 'base'}, {id: 'task:gone'}, {id: 'route'}];
  const s = normalizeStack(saved, ['t1', 't2', 't3']);
  assert.deepEqual(ids(s), ['ofm', 'objects', 'task:t3', 'task:t1', 'task:t2', 'grid', 'base', 'zones', 'route']); // an old stack gets «zones» above its route, «ofm» above its objects, «grid» above its picture
  assert.deepEqual(s[1], {id: 'objects', visible: false, opacity: 0.5});
});

test('broken saved entries are ignored, opacity is clamped', () => {
  const s = normalizeStack([null, {id: 5}, {id: 'base', opacity: 7}, {id: 'base', opacity: 0.1}, {id: 'objects', opacity: 'x'}], []);
  assert.equal(s.find(e => e.id === 'base').opacity, 1);
  assert.equal(s.find(e => e.id === 'objects').opacity, 1);
  assert.equal(s.filter(e => e.id === 'base').length, 1);
});

test('move up/down, visibility, opacity, z-index', () => {
  let s = normalizeStack(null, ['t1']);
  s = moveLayer(moveLayer(s, 'base', -1), 'base', -1);
  assert.deepEqual(ids(s), ['task:t1', 'zones', 'route', 'ofm', 'base', 'objects', 'grid']);
  assert.equal(moveLayer(s, 'task:t1', -1), s, 'the top layer cannot go higher');
  assert.equal(moveLayer(s, 'grid', 1), s, 'the bottom layer cannot go lower');
  s = setLayer(s, taskLayer('t1'), {visible: false, opacity: 0.333});
  assert.deepEqual(s[0], {id: 'task:t1', visible: false, opacity: 0.33});
  const z = zIndexes(s);
  assert.ok(z['task:t1'] > z.route && z.route > z.ofm && z.ofm > z.base && z.base > z.objects);
  assert.ok(Object.values(z).every(v => v > 200 && v < 600), 'between Leaflet tiles and markers');
});

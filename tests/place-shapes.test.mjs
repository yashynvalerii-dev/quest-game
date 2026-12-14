// Owner 2026-12-13: on the player's map every place (task, zone, character) shows its GPS margin — the dashed line
// where «inside» starts, the same geometry as the lab and the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {placeShapes} from '../public/player/mapdata.js';
import {zoneDistance, zoneRadius} from '../public/engine/arrival.js';

const ring = [[50.0, 10.0], [50.0, 10.001], [50.0005, 10.001], [50.0005, 10.0], [50.0, 10.0]];
const area = {kind: 'object', lat: 50.00025, lon: 10.0005, shape: {type: 'area', rings: [ring]}, playerRadiusM: 10};

test('a contour: the place and a margin line at playerRadiusM from it (where the engine says «inside»)', () => {
  const s = placeShapes(area);
  assert.deepEqual(s.map(f => [f.role, f.kind]), [['place', 'polygon'], ['margin', 'line']]);
  for (const [lat, lon] of s[1].path.flat()) {
    const d = zoneDistance(area, {lat, lon});
    assert.ok(Math.abs(d - zoneRadius(area)) < 1.5, `the margin line is ${d.toFixed(1)} m from the building`);
  }
});

test('a contour without a margin and a circle without playerRadiusM: no margin line', () => {
  assert.deepEqual(placeShapes({...area, playerRadiusM: 0}).map(f => f.role), ['place']);
  assert.deepEqual(placeShapes({lat: 50, lon: 10, radiusM: 30}).map(f => f.role), ['place']);
});

test('a circle with playerRadiusM: the margin circle is radius + playerRadiusM', () => {
  const s = placeShapes({lat: 50, lon: 10, radiusM: 30, playerRadiusM: 10});
  assert.deepEqual(s.map(f => [f.role, f.kind, f.radiusM]), [['place', 'circle', 30], ['margin', 'circle', 40]]);
});

test('the player map draws tasks, zones and characters through placeShapes (one way for all)', () => {
  const src = readFileSync(new URL('../public/player/map.js', import.meta.url), 'utf8');
  assert.equal((src.match(/drawPlace\(/g) || []).length, 3, 'tasks + zones + characters');
  assert.ok(!/zoneOutline\(/.test(src), 'no second way of drawing the margin');
});

test('the whole place answers a tap — an invisible hit area over its GPS margin (field test 4)', () => {
  const src = readFileSync(new URL('../public/player/map.js', import.meta.url), 'utf8');
  assert.match(src, /const f = shapes\.find\(x => x\.role === 'margin'\) \|\| shapes\[0\];/);
  assert.equal((src.match(/tapOf\(`(task|zone|char):/g) || []).length, 3, 'tasks, zones and characters');
});

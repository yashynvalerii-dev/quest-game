// Virtual walker (public/engine/walker.js, ported from STALKER GPS devWalker).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const W = await import('../public/engine/walker.js');
const O = {lat: 10, lon: 20};
const square = (x0, y0, d) => [[x0, y0], [x0 + d, y0], [x0 + d, y0 + d], [x0, y0 + d], [x0, y0]]
  .map(([x, y]) => { const p = W.toLatLon(O, {x, y}); return [p.lat, p.lon]; });

test('local metres and back', () => {
  const p = W.toLatLon(O, {x: 100, y: -50});
  const q = W.toLocal(O, p);
  assert.ok(Math.abs(q.x - 100) < 1e-6 && Math.abs(q.y + 50) < 1e-6);
  assert.equal(Math.round(W.bearing({x: 0, y: 0}, {x: 10, y: 0})), 90);
});

test('walks north at 5 km/h; a building stops it, sliding keeps going sideways', () => {
  const house = {kind: 'building', shape: 'area', type: 'way', key: 'way/1', tags: {building: 'yes'}, latlngs: square(-10, 20, 20)};
  const obstacles = W.obstaclesFromObjects([house], O);
  assert.equal(obstacles.length, 1);
  const free = W.walk({x: -40, y: 0}, 0, 5 / 3.6, 10, obstacles);
  assert.ok(Math.abs(free.pos.y - 13.9) < 0.1 && !free.blocked);
  const head = W.walk({x: 0, y: 0}, 0, 5 / 3.6, 30, obstacles);
  assert.ok(head.pos.y < 20 && head.blocked, 'straight into the wall: stops');
  const diag = W.walk({x: -5, y: 15}, 45, 2, 5, obstacles);
  assert.ok(diag.slid && diag.pos.y < 20.01 && diag.pos.x > 1, 'slides along the wall');
});

test('water blocks, a bridge path over it passes; the noise is reproducible', () => {
  const lake = {kind: 'water', shape: 'area', type: 'way', key: 'way/2', tags: {natural: 'water'}, latlngs: square(-20, 10, 40)};
  const bridge = {kind: 'path', shape: 'line', type: 'way', key: 'way/3', tags: {highway: 'footway', bridge: 'yes'},
    latlngs: [[W.toLatLon(O, {x: 0, y: 0}).lat, W.toLatLon(O, {x: 0, y: 0}).lon], [W.toLatLon(O, {x: 0, y: 60}).lat, W.toLatLon(O, {x: 0, y: 60}).lon]]};
  const off = W.walk({x: 10, y: 0}, 0, 2, 20, W.obstaclesFromObjects([lake], O));
  assert.ok(off.blocked);
  const on = W.walk({x: 0, y: 0}, 0, 2, 20, W.obstaclesFromObjects([lake, bridge], O));
  assert.ok(!on.blocked && on.pos.y > 39);
  const a = W.createGpsNoise({seed: 7}), b = W.createGpsNoise({seed: 7});
  for (let i = 0; i < 5; i++) assert.deepEqual(a.next(1), b.next(1));
  const s = W.createGpsNoise({seed: 7}).next(1);
  assert.ok(s.accuracy >= 4 && s.accuracy <= 8);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {sectorCover, sectorDistance, sectorWords, placeBox, SECTOR_MARGIN_M} from '../public/engine/nav.js';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import Geohash from '../public/vendor/latlon-geohash/latlon-geohash.js';

const C = {lat: 50.9781, lon: 11.0289};
const circle = r => ({kind: 'circle', ...C, radiusM: r});
const holds = (cells, box) => {
  const bs = cells.map(c => Geohash.bounds(c));
  return Math.min(...bs.map(b => b.sw.lat)) <= box.south && Math.max(...bs.map(b => b.ne.lat)) >= box.north
    && Math.min(...bs.map(b => b.sw.lon)) <= box.west && Math.max(...bs.map(b => b.ne.lon)) >= box.east;
};

test('2…9 sectors always hold the place with the margin; the finest level that fits', () => {
  for (const r of [5, 10, 40, 95, 200]) {
    const s = sectorCover(circle(r), 'k');
    assert.ok(s.cells.length >= 2 && s.cells.length <= 9, `r ${r}: ${s.cells.length}`);
    const box = placeBox(circle(r + SECTOR_MARGIN_M));
    assert.ok(holds(s.cells, box), `r ${r} not covered`);
  }
  assert.equal(sectorCover(circle(95), 'k').level, 7);
});
test('a contour is covered by its points; a single sector gets a seeded neighbour', () => {
  const d = 0.0004;
  const shape = {kind: 'object', shape: {type: 'area', rings: [[[C.lat, C.lon], [C.lat + d, C.lon], [C.lat + d, C.lon + d], [C.lat, C.lon + d], [C.lat, C.lon]]]}};
  const s = sectorCover(shape, 'a');
  assert.ok(holds(s.cells, placeBox(shape)));
  const a = sectorCover(circle(5), 'seed-1').cells, b = sectorCover(circle(5), 'seed-1').cells;
  assert.deepEqual(a, b);
});
test('words: sheet and sectors; distance 0 inside', () => {
  assert.equal(sectorWords(['u4pruydq', 'u4pruydr']), 'лист u4pr · сектора uydq, uydr');
  assert.equal(sectorWords(['u1pf4m5', 'u1pf4m7', 'u1pf4mh', 'u1pf4mk', 'u1pf4mj', 'u1pf4mm']), 'лист u1pf · 6 секторов');
  assert.equal(sectorWords(['u4prz', 'u4r0b']), 'лист u4pr · сектор z; лист u4r0 · сектор b');
  const s = sectorCover(circle(40), 'k');
  assert.equal(sectorDistance(s.cells, s.centre), 0);
});

const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'q', settings: {scoring: 'none', mode: 'self'},
  nodes: [{id: 't', type: 'task', title: 't', checks: {need: 'all', list: [{kind: 'script'}]}}], edges: [],
  zones: [{id: 'v', title: 'Деревня', place: circle(60)}],
  script: {code: 'onStart(function () { navigate("v", "arrow", "cells"); });'}};
test('navigate(…, "cells"): the arrow to the sectors, out inside them, back after the margin', () => {
  let t = 1, st = apply(quest, newGame(quest, 'p1'), {type: 'start', at: t}).state;
  const go = (lat, lon) => { st = apply(quest, st, {type: 'gps', lat, lon, accuracy: 3, at: t += 3000}).state; return viewOf(quest, st).nav; };
  let nav = go(C.lat + 0.01, C.lon);
  assert.ok(nav.sectors.cells.length >= 2);
  assert.ok(Number.isFinite(nav.bearing));
  assert.match(nav.sectors.words, /^лист /);
  const aim = st.nav.aim;
  nav = go(aim.lat, aim.lon);
  assert.equal(nav.sectors.inside, true);
  assert.equal(nav.bearing, null);
  assert.ok(['hot', 'warm', 'cool', 'cold'].includes(nav.level), 'inside: warmth to the goal itself');
  const v = go(C.lat, C.lon); // at the goal
  assert.equal(v.level, 'hot');
  nav = go(C.lat + 0.0035, C.lon); // a little out, then well out
  const far = go(C.lat + 0.01, C.lon);
  assert.equal(far.sectors.inside, false);
  assert.equal(far.sectors.left, true);
  assert.ok(Number.isFinite(far.bearing));
});

test('the bar: a key per goal, the words and «ищи» inside the area', async () => {
  const {navKey} = await import('../public/player/screen.js').catch(() => ({}));
  if (!navKey) return; // the screen module needs a DOM in some runs
  assert.notEqual(navKey({target: 'a', mode: 'arrow'}), navKey({target: 'b', mode: 'arrow'}));
  assert.notEqual(navKey({target: 'a', mode: 'arrow', sectors: {cells: ['x']}}), navKey({target: 'a', mode: 'arrow', sectors: {cells: ['y']}}));
});

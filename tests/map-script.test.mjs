// D-065: the scenario restricts the player's map for a while; lifted → the player's own choice is back.
// Restrictions stack by source: a zone's onEnter/onExit work in that zone's name (overlapping jammer zones).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {pickBasemap, allowedBasemaps} from '../public/map/basemaps.js';
import {logicFindings} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const C = (lat, lon = 10.0) => ({kind: 'circle', lat, lon, radiusM: 40, playerRadiusM: 10, exitBufferPct: 15});
const JAM = `
onEnter("jam1", function () { mapOff("Помехи: карта недоступна"); });
onExit("jam1", function () { mapOn(); });
onEnter("jam2", function () { mapOff("Помехи: карта недоступна"); });
onExit("jam2", function () { mapOn(); });`;
const quest = (code = JAM, settings = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-ms', title: 'ms', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x', ...settings},
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  // jam1 at 50.000, jam2 at 50.0006 (≈67 m): they overlap between 50.0002 and 50.0004
  zones: [{id: 'jam1', title: 'Помехи 1', place: C(50.0), visible: true}, {id: 'jam2', title: 'Помехи 2', place: C(50.0006), visible: true}],
  script: {code},
});
const at = (from, lat) => [0, 1, 2, 3].map(i => [from + i * 1000, {type: 'gps', lat, lon: 10.0, accuracy: 3}]);
function run(q, steps, st = null) {
  st ??= newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}

test('a jammer zone: in → the map is off with the scenarist’s text; out → back', () => {
  const q = quest();
  let r = run(q, [[0, {type: 'start'}], ...at(1000, 49.99)]);
  assert.equal(r.view.map, null);
  r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997)]);
  assert.equal(r.view.map.off, 'Помехи: карта недоступна');
  r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997), ...at(6000, 49.99)]);
  assert.equal(r.view.map?.off ?? null, null);
});

test('overlapping jammer zones: out of one, still in the other → the map stays off', () => {
  const q = quest();
  let r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997), ...at(6000, 50.0003)]); // in both
  assert.ok(r.view.map.off);
  r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997), ...at(6000, 50.0003), ...at(11000, 50.0009)]); // out of jam1, in jam2
  assert.ok(r.view.map.off, 'still in jam2');
  r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997), ...at(6000, 50.0003), ...at(11000, 50.0009), ...at(16000, 50.003)]);
  assert.equal(r.view.map?.off ?? null, null, 'out of both');
});

test('a restart inside the zone keeps the map off (it is in the save)', () => {
  const q = quest();
  const r = run(q, [[0, {type: 'start'}], ...at(1000, 49.9997)]);
  const saved = JSON.parse(JSON.stringify(r.st));
  assert.ok(viewOf(q, saved).map.off);
});

test('base maps: the scenario narrows inside the quest list; null lifts; an empty meeting is an error', () => {
  const q = quest('onStart(function () { mapBasemaps(["sat"]); });', {basemaps: ['osm', 'sat']});
  let r = run(q, [[0, {type: 'start'}]]);
  assert.deepEqual(r.view.map.basemaps, ['sat']);
  assert.deepEqual(allowedBasemaps(q, r.view.map.basemaps).allowed, ['sat']);
  assert.equal(pickBasemap(q, 'osm', r.view.map.basemaps), 'sat', 'the player’s OSM waits');
  assert.equal(pickBasemap(q, 'osm', null), 'osm', 'lifted → the player’s choice');
  const q2 = quest('onStart(function () { mapBasemaps(["topo"]); });', {basemaps: ['osm', 'sat']});
  r = run(q2, [[0, {type: 'start'}]]);
  assert.ok(r.notes.some(n => n.type === 'script-error'));
  assert.ok(logicFindings(q2, q2.script.code).some(f => f.code === 'an.basemap-none'));
  const q3 = quest('onStart(function () { mapBasemaps(["sat"]); mapBasemaps(null); });');
  assert.equal(run(q3, [[0, {type: 'start'}]]).view.map.basemaps, null);
});

test('trail and buttons: off / on; unknown button is an error', () => {
  const q = quest('onStart(function () { trailOff(); mapButtonOff("fit"); });\nonCommand("x", "y", function () {});');
  let r = run(q, [[0, {type: 'start'}]]);
  assert.equal(r.view.map.trail, false);
  assert.equal(r.view.map.buttons.fit, false);
  const q2 = quest('onStart(function () { trailOff(); trailOn(); mapButtonOff("fit"); mapButtonOn("fit"); });');
  r = run(q2, [[0, {type: 'start'}]]);
  assert.equal(r.view.map.trail, true); assert.deepEqual(r.view.map.buttons, {});
  const q3 = quest('onStart(function () { mapButtonOff("compass"); });');
  assert.ok(run(q3, [[0, {type: 'start'}]]).notes.some(n => n.type === 'script-error'));
  assert.ok(logicFindings(q3, q3.script.code).some(f => f.code === 'an.map-button'));
});

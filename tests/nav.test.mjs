// Navigation to a goal (owner 2026-12-06): arrow, «горячо-холодно», detector, a marker, distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {navLevel, bearingDeg, beepMs, areaMarker} from '../public/engine/nav.js';
import {logicFindings} from '../public/editor/analyze.js';
import {distanceM} from '../public/engine/v2.js';

const zone = (id, lat, lon, r = 10) => ({id, title: id, place: {kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 5, exitBufferPct: 15}});
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-n', title: 'n', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'd', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], items: [], zones: [zone('cache', 50.001, 10)],
  hud: [{id: 'dist', title: 'До тайника', source: {kind: 'distance', ref: 'cache'}, show: 'number'}],
  script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, fixes) {
  let st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state; let t = T;
  for (const [lat, lon] of fixes) st = apply(q, st, {type: 'gps', lat, lon, accuracy: 3, at: (t += 2000)}).state;
  return {st, view: viewOf(q, st)};
}

test('the arrow: bearing, metres to the zone edge, closer / farther; the HUD shows the distance', () => {
  const q = quest('onStart(function () { navigate("cache", "arrow", "exact"); });');
  const {view} = play(q, [[50, 10], [50.0003, 10]]);
  assert.equal(view.nav.mode, 'arrow');
  assert.equal(view.nav.bearing, 0); // due north
  const edge = Math.round(distanceM({lat: 50.0003, lon: 10}, {lat: 50.001, lon: 10}) - 10);
  assert.equal(view.nav.distance, edge);
  assert.equal(view.nav.trend, 'closer');
  assert.equal(view.nav.marker.exact, true);
  assert.equal(view.hud[0].value, edge);
  const back = play(q, [[50, 10], [50.0003, 10], [49.9995, 10]]).view;
  assert.equal(back.nav.trend, 'farther');
});

test('«горячо-холодно» and the detector: levels by metres, a beep that quickens, an «примерно» marker that holds the goal', () => {
  assert.deepEqual([5, 30, 100, 400].map(navLevel), ['hot', 'warm', 'cool', 'cold']);
  assert.ok(beepMs(5) < beepMs(100) && beepMs(100) < beepMs(1000));
  assert.ok(Math.abs(bearingDeg({lat: 50, lon: 10}, {lat: 50, lon: 10.01}) - 90) < 1);
  const q = quest('onStart(function () { navigate("cache", "hotcold", "area"); }); onEnter("cache", function () { navOff(); });');
  let {view} = play(q, [[50, 10]]);
  assert.equal(view.nav.level, 'cool');
  const m = view.nav.marker;
  assert.equal(m.exact, false);
  assert.ok(distanceM(m, {lat: 50.001, lon: 10}) < m.radiusM); // the goal is inside the ring
  ({view} = play(q, [[50, 10], [50.001, 10], [50.001, 10], [50.001, 10]]));
  assert.equal(view.nav, null); // navOff on arrival
  assert.ok(areaMarker(zone('x', 1, 1).place, 'a').radiusM > 0);
});

test('the analyzer knows the goals', () => {
  const codes = c => logicFindings(quest(''), c).map(f => f.code);
  assert.ok(codes('onStart(function () { navigate("nowhere", "arrow", "none"); });').includes('an.no-place'));
  assert.ok(!codes('onStart(function () { navigate("cache", "arrow", "none"); });').includes('an.no-place'));
});

// Developer mode (owner 2026-12-16): the virtual figure and its marks in the field report.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDevWalker, DEV} from '../public/player/devwalk.js';
import {newFieldLog, devFix, gpsFix, addEvent, devPeriods, fieldMarkdown} from '../public/player/fieldlog.js';

const A = {lat: 52, lon: 13};
const north = (a, b) => (b.lat - a.lat) * 111195;

test('the figure stands, walks north at 5 km/h, turns by 15°, and speeds up by turns', () => {
  const w = createDevWalker(A);
  let f = w.step(1);
  assert.equal(f.lat, A.lat); assert.equal(f.dev, true); assert.equal(f.accuracy, DEV.accuracyM);
  w.toggle();
  f = w.step(10);
  assert.ok(Math.abs(north(A, f) - 13.9) < 0.3, `~13.9 m in 10 s, got ${north(A, f)}`);
  w.turn(15); assert.equal(w.state().heading, 15);
  w.turn(-30); assert.equal(w.state().heading, 345);
  assert.deepEqual([w.cycleSpeed(), w.cycleSpeed(), w.cycleSpeed(), w.cycleSpeed(), w.cycleSpeed()], [1.5, 2, 5, 0.5, 1]);
  w.toggle(); const s = w.step(5); assert.deepEqual(w.step(5), {...s, at: w.step(5).at}, 'stopped');
});

test('«go here» walks to the point and stops there; the state survives a reload', () => {
  const w = createDevWalker(A);
  const goal = {lat: A.lat + 30 / 111195, lon: A.lon};
  w.goTo(goal);
  for (let i = 0; i < 30; i++) w.step(1);
  const st = w.state();
  assert.ok(Math.abs(north(A, st.pos) - 30) < DEV.arriveM + 0.1);
  assert.equal(st.walking, false); assert.equal(st.target, null);
  const again = createDevWalker(A, JSON.parse(JSON.stringify(w.saved())));
  assert.deepEqual(again.state().pos, st.pos);
});

test('virtual fixes go to the track only; the report says the walk was virtual', () => {
  const log = newFieldLog({questId: 'q', title: 'Q', code: 'X', version: 'v', at: 0});
  gpsFix(log, {lat: 52, lon: 13, accuracy: 3}, 1000);
  addEvent(log, 'dev-on', {}, 2000);
  for (let i = 0; i <= 290; i++) devFix(log, {lat: 52 + i * 0.00002, lon: 13}, 10000 + i * 1000); // every second, as in play
  addEvent(log, 'dev-off', {}, 300000);
  gpsFix(log, {lat: 52, lon: 13, accuracy: 5}, 301000);
  assert.equal(log.gps.n, 2, 'statistics count real fixes only');
  assert.ok(log.track.some(p => p.dev));
  assert.ok(!log.events.some(e => e.type === 'gps-gap'), 'leaving the mode is not a GPS gap');
  assert.deepEqual(devPeriods(log, 400000), [{from: 2000, to: 300000}]);
  const md = fieldMarkdown(log, {quest: {zones: [], title: 'Q'}, now: 400000});
  assert.match(md, /Режим разработчика.*не полевой результат/);
  assert.match(md, /режим разработчика включён/);
});

test('the figure starts in the game area when the real position is far from it (16.12: 1593 km away)', async () => {
  const {devStartAt, gameCentre} = await import('../public/player/devwalk.js');
  const quest = {zones: [{place: {lat: 39.0, lon: -0.17}}, {place: {lat: 39.002, lon: -0.172}}], characters: [{place: {lat: 39.001, lon: -0.171}}]};
  const c = gameCentre(quest);
  assert.ok(Math.abs(c.lat - 39.001) < 1e-9 && Math.abs(c.lon + 0.171) < 1e-9);
  assert.deepEqual(devStartAt(quest, {lat: 52, lon: 13}), c, 'far away — the middle of the game');
  assert.deepEqual(devStartAt(quest, {lat: 39.0015, lon: -0.1712}), {lat: 39.0015, lon: -0.1712}, 'in the area — where the phone is');
  assert.deepEqual(devStartAt(quest, null), c);
  assert.equal(devStartAt({zones: []}, null), null);
});

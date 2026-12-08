// The place of a task (owner 2026-12-08, D-042): none — the objective is not a place; its own point; or a reference to a
// zone — one source of truth (Skyrim's quest aliases, an Unreal objective on a trigger volume). The scenario department's
// list of checks, one test each.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest, newTask, upgraded} from '../public/quest/format.js';
import {setTaskPlace} from '../public/quest/edit.js';
import {buildReport} from '../public/editor/analyze.js';
import {playerPlaces} from '../public/player/mapdata.js';

const dump = {kind: 'circle', lat: 50, lon: 10, radiusM: 40, playerRadiusM: 10, exitBufferPct: 15};
const task = (id, extra) => ({id, type: 'task', activity: 'a1', title: id, text: 'x', revision: 1, show: {mode: 'text'},
  checks: {need: 'all', list: [{kind: 'script'}]}, ...extra});
const quest = (nodes, code = '', zones = [{id: 'dump', title: 'Свалка', place: dump}]) => ({format: 'quest-game/scenario', formatVersion: 2,
  id: 'q-p', title: 'p', status: 'draft', settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [], participants: [],
  activities: [{id: 'a1', title: 'Сбор', start: nodes[0].id}], nodes: [...nodes, {id: 'f1', type: 'finish', activity: 'a1', text: 'Готово'}],
  edges: nodes.map((n, i) => ({from: n.id, to: nodes[i + 1]?.id ?? 'f1'})), zones,
  items: [{id: 'scrap', title: 'Металлолом', props: {}}], characters: [], script: {code}});
const errors = q => validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code);
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events) {
  let st = newGame(q, 'p'); let t = T;
  for (const ev of [{type: 'start'}, ...events]) st = apply(q, st, {...ev, at: (t += 1000)}).state;
  return st;
}
const at = (lat, lon) => [1, 2, 3, 4].map(() => ({type: 'gps', lat, lon, accuracy: 3}));
const ok = id => ({type: 'confirm', node: id});

test('no place, «по сценарию» only: valid, plays, completed by the block; no marker, no distance', () => {
  const q = quest([task('t1')], 'onStart(function () { spawn("scrap", "player"); }); onGet("scrap", function () { if (taskOpen("t1")) completeTask("t1"); });');
  assert.deepEqual(errors(q), []);
  const st = play(q, []);
  assert.ok(st.done.t1);
  const fresh = newGame(q, 'p');
  const v = viewOf(q, apply(q, fresh, {type: 'start', at: T}).state);
  assert.equal(v.items.find(i => i.id === 't1')?.place, undefined);
  assert.deepEqual(playerPlaces(q, v, null), []);
  assert.deepEqual(buildReport(q, q.script.code, {robot: false}).findings.filter(f => f.level === 'error'), []);
});

test('GPS without a place is refused; a map point or distance without a place too', () => {
  assert.ok(errors(quest([task('t1', {checks: {need: 'all', list: [{kind: 'gps'}]}})])).includes('place.missing'));
  assert.ok(errors(quest([task('t1', {show: {mode: 'map-point'}})])).includes('place.missing'));
});

test('two tasks on one zone: both resolved; GPS arrival in the zone counts; moving the zone moves both', () => {
  const ref = {kind: 'zone', zone: 'dump'};
  const gps = {checks: {need: 'all', list: [{kind: 'gps', confirm: 'Я на месте'}]}, place: ref};
  const q = quest([task('t1', gps), task('t2', {...gps, show: {mode: 'map-point'}})]);
  assert.deepEqual(errors(q), []);
  const u = upgraded(q);
  for (const id of ['t1', 't2']) assert.deepEqual(u.nodes.find(n => n.id === id).place, {...dump, zone: 'dump'});
  assert.deepEqual(q.nodes[0].place, ref, 'the scenario keeps the reference');
  const st = play(q, [...at(50, 10), ok('t1'), {type: 'gps', lat: 50.1, lon: 10, accuracy: 3}, ...at(50, 10), ok('t2')]);
  assert.ok(st.done.t1 && st.done.t2);
  // the zone moved 1 km north: the old spot no longer counts, the new one does — for both tasks
  const moved = {...q, zones: [{id: 'dump', title: 'Свалка', place: {...dump, lat: 50.01}}]};
  assert.ok(!play(moved, [...at(50, 10), ok('t1')]).done.t1);
  assert.ok(play(moved, [...at(50.01, 10), ok('t1')]).done.t1);
  assert.equal(upgraded(moved).nodes[1].place.lat, 50.01);
});

test('a reference to a missing zone: a build error, no silent geometry; the game shows no place', () => {
  const q = quest([task('t1', {place: {kind: 'zone', zone: 'dump'}, show: {mode: 'map-point'}})], '', []);
  assert.ok(errors(q).includes('place.zone-missing'));
  const v = viewOf(q, apply(q, newGame(q, 'p'), {type: 'start', at: T}).state);
  assert.ok(!Number.isFinite(v.items.find(i => i.id === 't1')?.place?.lat));
});

test('the place is a hint: the scrap counts wherever it was got', () => {
  const q = quest([task('t1', {place: {kind: 'zone', zone: 'dump'}, show: {mode: 'map-point'}})],
    'onGet("scrap", function () { if (taskOpen("t1")) completeTask("t1"); }); onStart(function () { spawn("scrap", "player"); });');
  const st = play(q, at(51, 11)); // far from the dump
  assert.ok(st.done.t1);
});

test('the editor: a task added without a point has no place stub; «Место: нет» drops a map display', () => {
  const t1 = newTask('t1');
  assert.equal(t1.place, undefined);
  assert.equal(t1.show.mode, 'text');
  assert.ok(newTask('t2', {lat: 50, lon: 10}).place?.lat === 50, 'a click on the map still makes a point');
  const q = quest([task('t1', {place: dump, show: {mode: 'distance'}})]);
  const none = setTaskPlace(q, 't1', null);
  assert.equal(none.nodes[0].place, undefined);
  assert.equal(none.nodes[0].show.mode, 'text');
  const z = setTaskPlace(q, 't1', {kind: 'zone', zone: 'dump'});
  assert.deepEqual(z.nodes[0].place, {kind: 'zone', zone: 'dump'}, 'replaced whole, not merged with the old point');
});

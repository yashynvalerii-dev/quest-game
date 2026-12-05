// K3: zones (onEnter / onExit / inZone) and timers (timer / onTimer / stopTimer / timeLeft) — docs/SCENARIO_LANGUAGE.md §13.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {logicFindings} from '../public/editor/analyze.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, extra = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-z', title: 'z', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'swamp', title: 'Болото', place: Z, visible: true}],
  script: {code}, ...extra,
});

function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const gps = (lat, lon) => ({type: 'gps', lat, lon, accuracy: 3});
const walkIn = (from) => [0, 1, 2, 3].map(i => [from + i * 1000, gps(50.0001, 10.0)]);
const walkOut = (from) => [0, 1, 2, 3].map(i => [from + i * 1000, gps(50.01, 10.0)]);

test('a zone: in (steady GPS), out (with a margin), inZone, visible on the map', () => {
  const q = quest(`onEnter("swamp", function () { add("n", 1); say("Топь!"); });
onExit("swamp", function () { add("n", 10); });
onStart(function () { set("n", inZone("swamp") ? 100 : 0); });`);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(r.st.vars.n, 1);
  assert.ok(r.st.zones.swamp.inside);
  assert.deepEqual(r.view.zones.map(z => [z.id, z.inside]), [['swamp', true]]);
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), ...walkOut(6000)]);
  assert.equal(r.st.vars.n, 11);
  // the edge does not flicker: 55 m from the centre (inside radius + margin) stays inside
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), ...[0, 1, 2, 3].map(i => [6000 + i * 1000, gps(50.0005, 10.0)])]);
  assert.equal(r.st.vars.n, 1);
});

test('timers ring once, can be restarted, stopped, and tell the time left', () => {
  const q = quest(`onStart(function () { timer("boom", 60); timer("never", 30); stopTimer("never"); });
onTimer("boom", function () { add("n", 1); if (get("n") < 3) { timer("boom", 60); } });
onTimer("never", function () { set("n", -100); });
onEnter("swamp", function () { set("n", timeLeft("boom")); });`);
  let r = play(q, [[0, {type: 'start'}], [59000, {type: 'tick'}]]);
  assert.equal(r.st.vars.n, 0);
  r = play(q, [[0, {type: 'start'}], [60000, {type: 'tick'}]]);
  assert.equal(r.st.vars.n, 1);
  r = play(q, [[0, {type: 'start'}], [60000, {type: 'tick'}], [120000, {type: 'tick'}], [180000, {type: 'tick'}], [240000, {type: 'tick'}]]);
  assert.equal(r.st.vars.n, 3);
  r = play(q, [[0, {type: 'start'}], ...walkIn(20000)]);
  assert.equal(r.st.vars.n, 38); // entered at 22 s (2 s of steady GPS) → 38 s left
});

test('bad timers are script errors; a finished game rings nothing', () => {
  for (const code of ['onStart(function () { timer("", 5); });', 'onStart(function () { timer("a", -1); });', 'onStart(function () { inZone("nope"); });']) {
    assert.ok(play(quest(code), [[0, {type: 'start'}]]).notes.some(n => n.type === 'script-error'), code);
  }
  const q = quest('onStart(function () { timer("a", 10); }); onTimer("a", function () { say("x"); });');
  const r = play(q, [[0, {type: 'start'}], [1000, {type: 'submit', node: 't1', kind: 'code', value: '1'}], [20000, {type: 'tick'}]]);
  assert.ok(r.st.finished);
  assert.ok(!r.st.diary.some(d => d.text === 'x'));
});

test('the robot walks into zones and waits for timers', () => {
  const q = quest(`onEnter("swamp", function () { open("end"); });`);
  q.nodes[0].checks.list[0].value = 'никогда'; // only the zone leads to the finish… and the code
  const run = explore(q);
  assert.deepEqual(run.scriptErrors, []);
  assert.deepEqual(run.finishes.never, []);
  const q2 = quest(`onStart(function () { timer("t", 600); }); onTimer("t", function () { say("Время!"); });`);
  assert.deepEqual(explore(q2).scriptErrors, []);
});

test('the build: unknown zones, timers nobody hears, valid zones in the format', () => {
  const q = quest('');
  const codes = c => logicFindings(q, c).map(f => f.code);
  assert.ok(codes('onEnter("nope", function () {});').includes('an.no-zone'));
  assert.ok(codes('onStart(function () { if (inZone("nope")) { say("a"); } });').includes('an.no-zone'));
  assert.ok(codes('onStart(function () { timer("t", 5); });').includes('an.timer-no-handler'));
  assert.ok(codes('onTimer("t", function () {});').includes('an.timer-never-set'));
  assert.deepEqual(codes('onEnter("swamp", function () {}); onStart(function () { timer("t", 5); }); onTimer("t", function () {});')
    .filter(c => c.startsWith('an.timer') || c === 'an.no-zone' || c === 'an.no-step'), []);
  const issues = q2 => validateQuest(q2).issues.filter(i => i.code.startsWith('zone') || i.code === 'quest.zones').map(i => i.code);
  assert.deepEqual(issues(q), []);
  assert.deepEqual(issues(quest('', {zones: [{id: 'a b', title: 'x', place: Z}]})), ['zone.id']);
  assert.deepEqual(issues(quest('', {zones: [{id: 'a', title: '', place: {...Z, radiusM: 0}}]})), ['zone.title', 'zone.place']);
});

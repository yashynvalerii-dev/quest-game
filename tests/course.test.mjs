// owner 2027-01-02: a course — the leg of a legend on the bar (bearing, length, words), the phone's heading, the pace count
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newGame, apply, viewOf, COURSE_ACC_M, COURSE_STEP_M} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-co', title: 'co', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Иди', text: 'Иди', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}], zones: [], characters: [], vars: [], script: {code},
});
function run(q, steps) {
  let st = newGame(q, 'p'); const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const north = m => 50 + m / 111195; // metres north of 50.0°N

test('course() puts the leg on the view; the walked metres count sure fixes that moved ≥ 3 m', () => {
  const q = quest('onStart(function () { course("КП1", 75, 120, "перекрёсток дорожек"); });');
  assert.ok(validateQuest(q).ok);
  const fix = (ms, m, acc = 4) => [ms, {type: 'gps', lat: north(m), lon: 10, accuracy: acc}];
  const r = run(q, [[0, {type: 'gps', lat: 50, lon: 10, accuracy: 4}], [1, {type: 'start'}], fix(1000, 1), fix(2000, 2), fix(3000, 20), fix(4000, 60, 40), fix(5000, 50)]);
  assert.deepEqual({...r.view.course, walked: undefined}, {label: 'КП1', bearing: 75, of: 120, text: 'перекрёсток дорожек', walked: undefined});
  // the first fix after the start begins the count (1 m); 1 → 2 m: jitter adds nothing; → 20 m counts; ±40 m is ignored; → 50 m counts
  assert.ok(Math.abs(r.view.course.walked - 49) <= 1, String(r.view.course.walked));
  assert.equal(COURSE_ACC_M, 25); assert.equal(COURSE_STEP_M, 3);
});
test('«по словам» has no bearing; a new leg starts the count again; courseOff and a bad bearing', () => {
  const words = run(quest('onStart(function () { course("КП2", null, 100, "на север, метров 100"); });'), [[0, {type: 'start'}]]);
  assert.equal(words.view.course.bearing, null);
  const again = run(quest(`onStart(function () { course("КП1", 10, 50, ""); });
onEnter("x", function () {});`), [[1, {type: 'start'}], [500, {type: 'gps', lat: 50, lon: 10, accuracy: 4}], [1000, {type: 'gps', lat: north(30), lon: 10, accuracy: 4}]]);
  assert.ok(Math.abs(again.view.course.walked - 30) <= 1);
  const off = run(quest('onStart(function () { course("КП1", 10, 50, ""); courseOff(); });'), [[0, {type: 'start'}]]);
  assert.equal(off.view.course, null);
  const bad = run(quest('onStart(function () { course("КП1", 400, 50, ""); });'), [[0, {type: 'start'}]]);
  assert.equal(bad.view.course, null);
  assert.ok(bad.notes.some(n => /bearing/.test(JSON.stringify(n))));
});
test('the bar: the leg, the heading, «✓ на курсе» within 10°, the needle along the bearing; navigate() takes its place', () => {
  const s = readFileSync(new URL('../public/player/screen.js', import.meta.url), 'utf8');
  assert.match(s, /navBar\(view\.nav, [^)]*\)\) \|\| courseBar\(view\.course/);
  assert.match(s, /export const ON_COURSE_DEG = 10/);
  assert.match(readFileSync(new URL('../public/locales/ru.js', import.meta.url), 'utf8'), /'play\.course\.on': '✓ \{0\}° на курсе'/);
});

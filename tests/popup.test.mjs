// «Сообщение на экране» (scenario department 2026-12-02): until OK or N seconds, a queue, the diary, the close event.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {logicFindings} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-p', title: 'p', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'x', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}], edges: [{from: 't1', to: 'end'}], script: {code}});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const CODE = `onStart(function () {
  popup("hello", "Добро пожаловать!", {title: "Торговец"});
  popup("tip", "Подсказка на 5 секунд", {seconds: 5, diary: false});
});
onClose("hello", function () { add("n", 1); });`;

test('until OK and timed; a queue; the diary unless diary: false; the close event only for a press', () => {
  const q = quest(CODE);
  let r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual(r.view.popups.map(m => [m.name, m.timed, m.title]), [['hello', false, 'Торговец'], ['tip', true, '']]);
  assert.ok(r.st.diary.some(d => d.kind === 'message' && d.text === 'Торговец: Добро пожаловать!'));
  assert.ok(!r.st.diary.some(d => d.text === 'Подсказка на 5 секунд'));
  r = play(q, [[0, {type: 'start'}], [6000, {type: 'tick'}]]); // the timed one went by itself, the OK one stays
  assert.deepEqual(r.view.popups.map(m => m.name), ['hello']);
  r = play(q, [[0, {type: 'start'}], [1000, {type: 'close-popup', name: 'hello'}]]);
  assert.equal(r.st.vars.n, 1);
  assert.deepEqual(r.view.popups.map(m => m.name), ['tip']);
  assert.ok(play(q, [[0, {type: 'start'}], [1000, {type: 'close-popup', name: 'nope'}]]).notes.some(n => n.reason === 'no-such-popup'));
  // the same name replaces; a finished game shows none
  r = play(quest('onStart(function () { popup("a", "1"); popup("a", "2"); });'), [[0, {type: 'start'}]]);
  assert.deepEqual(r.view.popups.map(m => m.text), ['2']);
  r = play(quest(CODE), [[0, {type: 'start'}], [1000, {type: 'submit', node: 't1', kind: 'code', value: '1'}]]);
  assert.deepEqual(r.view.popups, []);
});

test('bad messages are script errors; the robot closes them; the build checks names', () => {
  for (const code of ['onStart(function () { popup("", "x"); });', 'onStart(function () { popup("a", "x", {seconds: -1}); });']) {
    assert.ok(play(quest(code), [[0, {type: 'start'}]]).notes.some(n => n.type === 'script-error'), code);
  }
  const run = explore(quest(CODE));
  assert.deepEqual(run.scriptErrors, []);
  assert.deepEqual(run.finishes.never, []);
  const codes = c => logicFindings(quest(''), c).map(f => f.code);
  assert.ok(codes('onClose("x", function () {});').includes('an.close-never-shown'));
  assert.ok(!codes(CODE).includes('an.close-never-shown'));
});

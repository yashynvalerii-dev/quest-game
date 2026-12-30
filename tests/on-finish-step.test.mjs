// Scenarist's demo 2026-12-19: onFinish("финал активности", f) → «__qgHandlers[N] is not a function».
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply} from '../public/engine/game.js';
import {inspectScript} from '../public/engine/script.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const task = (id, act, value) => ({id, type: 'task', title: id, text: 'x', revision: 1, activity: act, checks: {need: 'all', list: [{kind: 'code', value}]}, show: {mode: 'text'}});
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-f', title: 'Мир', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [], participants: [],
  activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1'}],
  nodes: [task('q1', 'quest', '1'), {id: 'qEnd', type: 'finish', text: 'Квест пройден', activity: 'quest'}, task('r1', 'race', '2'), {id: 'rEnd', type: 'finish', text: 'Финиш', activity: 'race'}],
  edges: [{from: 'q1', to: 'qEnd'}, {from: 'r1', to: 'rEnd'}], script: {code}});
function play(q) {
  let st = newGame(q, 'p'); const notes = [];
  for (const [ms, ev] of [[0, {type: 'start'}], [1000, {type: 'submit', node: 'q1', kind: 'code', value: '1'}], [2000, {type: 'submit', node: 'r1', kind: 'code', value: '2'}]]) {
    const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes);
  }
  return {st, errors: notes.filter(n => n.type === 'script-error')};
}

test('onFinish with a finish step answers that finish only; without — every finish', () => {
  const r = play(quest('onFinish("rEnd", function (s) { say("гонка " + s); }); onFinish(function (s) { say("любой " + s); });'));
  assert.deepEqual(r.errors, []);
  const said = r.st.diary.map(d => d.text).filter(x => /гонка|любой/.test(x));
  assert.equal(said.filter(x => x.startsWith('гонка')).length, 1);
  assert.equal(said.filter(x => x.startsWith('любой')).length, 2);
});

test('a handler that is not a function is a clear error at check time, not a crash in the game', () => {
  const m = inspectScript('onEnter("z", 5);');
  assert.equal(m.ok, false);
  assert.match(m.error.message, /must be a function/);
});

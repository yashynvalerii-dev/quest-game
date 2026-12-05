// Free Play, stage 2 (owner «Согласен» 2026-12-05 22:11): activities — independent chains in the world, each with its
// own start and finishes («выполнена» / «провалена»); one ending does not stop the others or the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {validateQuest, toV2} from '../public/quest/format.js';
import {buildReport} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const code = (id, act, value) => ({id, type: 'task', title: id, text: 'x', revision: 1, activity: act,
  checks: {need: 'all', list: [{kind: 'code', value}]}, show: {mode: 'text'}});
const world = (extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-a', title: 'Мир', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [], participants: [],
  activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1'}],
  nodes: [code('q1', 'quest', '1'), {id: 'qEnd', type: 'finish', text: 'Квест пройден', activity: 'quest'},
    code('r1', 'race', '2'), {id: 'rEnd', type: 'finish', text: 'Не успели', result: 'failed', activity: 'race'}],
  edges: [{from: 'q1', to: 'qEnd'}, {from: 'r1', to: 'rEnd'}], ...extra});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const submit = (node, value) => ({type: 'submit', node, kind: 'code', value});

test('a world with two activities is valid; both start with the game and run side by side', () => {
  const q = world();
  assert.deepEqual(validateQuest(q).issues, []);
  const r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual(Object.keys(r.st.active).sort(), ['q1', 'r1']);
  assert.deepEqual(r.view.activities.map(a => [a.id, a.state]), [['quest', 'running'], ['race', 'running']]);
});

test('one activity ending does not stop the other; «провалена» is not the player’s result', () => {
  const q = world();
  let r = play(q, [[0, {type: 'start'}], [1000, submit('r1', '2')]]);
  assert.deepEqual(r.view.activities.map(a => [a.id, a.state]), [['quest', 'running'], ['race', 'failed']]);
  assert.equal(r.view.activities[1].text, 'Не успели');
  assert.deepEqual(Object.keys(r.st.active), ['q1']);
  assert.equal(r.st.finished, null, 'a failed activity is not a result');
  assert.ok(r.notes.some(n => n.type === 'activity-ended' && n.node === 'race' && n.value === 'failed'));
  r = play(q, [[0, {type: 'start'}], [1000, submit('r1', '2')], [2000, submit('q1', '1')]]);
  assert.deepEqual(r.view.activities.map(a => a.state), ['done', 'failed']);
  assert.deepEqual([r.st.finished.node, r.st.finished.activity], ['qEnd', 'quest']);
  assert.equal(r.st.ended, undefined, 'the world goes on');
});

test('an activity «кубиком» waits; the robot reports that nothing starts it', () => {
  const q = world({activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1', launch: 'block'}]});
  const r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual(Object.keys(r.st.active), ['q1']);
  assert.equal(r.view.activities[1].state, 'idle');
  const run = explore(q);
  assert.deepEqual(run.activities, {started: ['quest'], never: ['race']});
  assert.deepEqual(run.stuck, []);
  const rep = buildReport(q, '');
  assert.ok(rep.findings.some(f => f.code === 'an.activity-never' && f.params.title === 'Гонка'));
});

test('the validator: steps belong to an activity, edges stay inside it, the start is its own step', () => {
  const codes = q => validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code);
  const noAct = world(); delete noAct.nodes[0].activity;
  assert.ok(codes(noAct).includes('node.activity'));
  const cross = world({edges: [{from: 'q1', to: 'rEnd'}, {from: 'r1', to: 'rEnd'}]});
  assert.ok(codes(cross).includes('edge.cross-activity'));
  const wrongStart = world({activities: [{id: 'quest', title: 'Квест', start: 'r1'}, {id: 'race', title: 'Гонка', start: 'r1'}]});
  assert.ok(codes(wrongStart).includes('activity.start'));
  const badResult = world(); badResult.nodes[1].result = 'maybe';
  assert.ok(codes(badResult).includes('finish.result'));
  const empty = world({activities: [...world().activities, {id: 'x', title: 'Пусто'}]});
  assert.deepEqual(validateQuest(empty).issues.map(i => i.code), ['activity.empty']);
});

test('a quest of the one-line days opens as a world with one activity', () => {
  const old = {...world(), activities: undefined, start: 'q1', nodes: world().nodes.slice(0, 2).map(({activity, ...n}) => n), edges: [{from: 'q1', to: 'qEnd'}]};
  delete old.activities;
  const q = toV2(old);
  assert.deepEqual(q.activities, [{id: 'main', title: 'Основная', start: 'q1'}]);
  assert.deepEqual(validateQuest(old).issues, []);
  const r = play(old, [[0, {type: 'start'}], [1000, submit('q1', '1')]]);
  assert.equal(r.st.finished.node, 'qEnd');
});

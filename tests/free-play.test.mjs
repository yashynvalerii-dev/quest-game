// Free Play, stage 1 (owner «да» 2026-12-05): a world without start, tasks or finish plays; a finish ends its chain,
// not the world; the game ends by endGame / the organizer / a finish marked «ends».
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {validateQuest} from '../public/quest/format.js';
import {buildReport} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50, lon: 10, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const base = (extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-w', title: 'Мир', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'n', kind: 'number', initial: 0}], participants: [],
  nodes: [], edges: [], zones: [{id: 'swamp', title: 'Болото', place: Z}], ...extra});
const chain = (ends) => ({start: 't1', nodes: [{id: 't1', type: 'task', title: 'Код', text: 'x', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
  {id: 'end', type: 'finish', text: 'Линия пройдена', ...(ends ? {ends: true} : {})}], edges: [{from: 't1', to: 'end'}]});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const walkIn = from => [0, 1, 2, 3].map(i => [from + i * 1000, {type: 'gps', lat: 50.0001, lon: 10, accuracy: 3}]);

test('an empty world: valid, starts, its zones and timers work; the robot finds no error', () => {
  const q = base({script: {code: 'onEnter("swamp", function () { add("n", 1); timer("t", 5); }); onTimer("t", function () { add("n", 10); });'}});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  const r = play(q, [[0, {type: 'start'}], ...walkIn(1000), [20000, {type: 'tick'}]]);
  assert.equal(r.st.vars.n, 11);
  const rep = buildReport(q, q.script.code);
  assert.deepEqual(rep.findings.filter(f => f.level === 'error'), []);
  assert.deepEqual(explore(q).stuck, []);
});

test('a finish ends its chain, the world goes on; «ends» and endGame end the game', () => {
  const code = 'onEnter("swamp", function () { add("n", 1); });';
  let r = play(base({...chain(false), script: {code}}), [[0, {type: 'start'}], [500, {type: 'submit', node: 't1', kind: 'code', value: '1'}], ...walkIn(1000)]);
  assert.equal(r.st.finished.node, 'end');
  assert.equal(r.st.ended, undefined);
  assert.equal(r.st.vars.n, 1); // the zone still works after the finish
  assert.equal(r.view.ended, null);
  r = play(base({...chain(true), script: {code}}), [[0, {type: 'start'}], [500, {type: 'submit', node: 't1', kind: 'code', value: '1'}], ...walkIn(1000)]);
  assert.ok(r.st.ended);
  assert.equal(r.st.vars.n, 0);
  assert.ok(r.notes.some(n => n.reason === 'finished'));
  r = play(base({script: {code: 'onEnter("swamp", function () { endGame("Вы утонули"); });'}}), [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(r.view.ended.text, 'Вы утонули');
  r = play(base(), [[0, {type: 'start'}], [1000, {type: 'organizer', action: 'end', text: 'Стоп'}]]);
  assert.equal(r.view.ended.text, 'Стоп');
});

// D-062: leaving the zone during a mini-game — allow (default), close at once, warn with a countdown; back in time
// keeps the progress; no solving while away; the result «left» for the scenario.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';
import {leaveRule} from '../public/engine/minigames.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = (mini = {}, opts = '') => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-ml', title: 'ml', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'lab', title: 'Лаборатория', place: Z, visible: true}],
  minigames: [{id: 'mini1', kind: 'net', title: 'Связь', ...mini}],
  script: {code: `onEnter("lab", function () { if (!minigameOpen()) minigame("fix", "mini1"${opts}); });
onMinigameEnd("fix", function (r) { set("result", r); });`},
  vars: [{id: 'result', kind: 'text', initial: ''}],
});
const fix = (ms, lat) => [ms, {type: 'gps', lat, lon: 10.0, accuracy: 3}];
const inside = from => [0, 1, 2, 3].map(i => fix(from + i * 1000, 50.0));
const outside = from => [0, 1, 2, 3].map(i => fix(from + i * 1000, 50.001)); // ≈110 m north
function run(q, steps) {
  let st = newGame(q, 'p'); const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const start = [[0, {type: 'start'}], ...inside(1000)];

test('the leave rule: allow by default, the call wins over the list, limits checked', () => {
  assert.equal(leaveRule(null, null), null);
  assert.deepEqual(leaveRule({leave: 'warn', leaveSeconds: 30}, null), {mode: 'warn', seconds: 30});
  assert.deepEqual(leaveRule({leave: 'warn'}, {leave: 'close'}), {mode: 'close', seconds: 20});
  assert.throws(() => leaveRule({leave: 'maybe'}, null));
  assert.throws(() => leaveRule({leave: 'warn', leaveSeconds: 1}, null));
});

test('allow (default): leaving changes nothing', () => {
  const {view} = run(quest(), [...start, ...outside(10000)]);
  assert.equal(view.mini.name, 'fix'); assert.equal(view.mini.away, null);
});

test('close: leaving closes it at once with «left», the progress is gone', () => {
  const {st, view, notes} = run(quest({leave: 'close'}), [...start, [6000, {type: 'minigame-save', name: 'fix', save: 'abc'}], ...outside(10000)]);
  assert.equal(view.mini, null);
  assert.ok(notes.some(n => n.type === 'minigame-ended' && n.value === 'left'));
  assert.equal(st.vars.result, 'left');
});

test('warn: a countdown; back in time → it goes on with its progress', () => {
  const q = quest({leave: 'warn', leaveText: 'Вернись к терминалу!', leaveSeconds: 30});
  let r = run(q, [...start, [6000, {type: 'minigame-save', name: 'fix', save: 'abc'}], ...outside(10000)]);
  assert.equal(r.view.mini.away.text, 'Вернись к терминалу!');
  assert.ok(r.notes.some(n => n.type === 'minigame-away'));
  r = run(q, [...start, [6000, {type: 'minigame-save', name: 'fix', save: 'abc'}], ...outside(10000), ...inside(20000)]);
  assert.equal(r.view.mini.away, null);
  assert.equal(r.view.mini.save, 'abc', 'the progress is kept');
  assert.ok(r.notes.some(n => n.type === 'minigame-back'));
});

test('warn: not back in time → closed with «left»', () => {
  const q = quest({leave: 'warn', leaveSeconds: 10});
  const r = run(q, [...start, ...outside(10000), [40000, {type: 'tick'}]]);
  assert.equal(r.view.mini, null); assert.equal(r.st.vars.result, 'left');
});

test('warn: no solving while away', () => {
  const q = quest({leave: 'warn', leaveSeconds: 60});
  const r = run(q, [...start, ...outside(10000), [15000, {type: 'minigame-end', name: 'fix', result: 'solved'}]]);
  assert.ok(r.view.mini, 'still open');
  assert.ok(r.notes.some(n => n.type === 'refused' && n.reason === 'minigame-away'));
});

test('the JS options win and may name the zone', () => {
  const r = run(quest({}, ', "", {leave: "close", zone: "lab"}'), [...start, ...outside(10000)]);
  assert.equal(r.view.mini, null);
});

test('the format checks the list entry’s rule', () => {
  assert.equal(validateQuest(quest({leave: 'warn', leaveSeconds: 30, leaveText: 'x'})).ok, true);
  assert.equal(validateQuest(quest({leave: 'nope'})).ok, false);
});

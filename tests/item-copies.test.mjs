// Copies of items (scenario department 2026-12-02): a template → copies with own ids, properties and places.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-c', title: 'c', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'a', kind: 'text', initial: ''}, {id: 'b', kind: 'text', initial: ''}, {id: 'hp', kind: 'number', initial: 50}],
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'x', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец'}], edges: [{from: 't1', to: 'end'}],
  items: [{id: 'kit', title: 'Аптечка', icon: '🩹', props: {heal: 20}, start: {where: 'nowhere'}, commands: [{id: 'use', title: 'Использовать'}]}],
  script: {code}});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const CODE = `onStart(function () {
  set("a", spawn("kit"));
  set("b", spawn("kit", "player"));
  setProp(get("b"), "heal", 50);
});
onGet("kit", function (id) { say("Получена " + itemTitle(id) + " " + id); });
onCommand("kit", "use", function (target, obj) { add("hp", prop(obj, "heal")); destroy(obj); });`;

test('two kits from one template: different ids, own properties; using one leaves the other', () => {
  const q = quest(CODE);
  let r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual([r.st.vars.a, r.st.vars.b], ['kit#1', 'kit#2']);
  assert.deepEqual(r.view.bag.map(i => [i.id, i.title, i.props.heal, i.template]), [['kit#1', 'Аптечка', 20, 'kit'], ['kit#2', 'Аптечка', 50, 'kit']]);
  assert.deepEqual(r.view.bag[0].commands.map(c => c.id), ['use']); // the template's buttons
  assert.ok(r.st.diary.some(d => d.text === 'Получена Аптечка kit#1')); // onGet of the template hears its copies
  r = play(q, [[0, {type: 'start'}], [1000, {type: 'command', obj: 'kit#2', command: 'use'}]]);
  assert.equal(r.st.vars.hp, 100);
  assert.deepEqual(r.view.bag.map(i => i.id), ['kit#1']);
  assert.equal(r.st.items['kit#2'], undefined); // gone, not «nowhere»
});

test('copies at a step, the limits, the declared item cannot be destroyed; the robot copes', () => {
  let r = play(quest('onStart(function () { spawn("kit", "t1"); });'), [[0, {type: 'start'}]]);
  assert.equal(Object.values(r.st.items).find(v => v.tpl).at, 'step:t1');
  for (const code of ['onStart(function () { spawn("nope"); });', 'onStart(function () { destroy("kit"); });', 'onStart(function () { spawn("kit", "nowhere-step"); });']) {
    assert.ok(play(quest(code), [[0, {type: 'start'}]]).notes.some(n => n.type === 'script-error'), code);
  }
  r = play(quest('onStart(function () { for (var i = 0; i < 501; i++) { spawn("kit", "nowhere"); } });'), [[0, {type: 'start'}]]);
  assert.ok(r.notes.some(n => n.type === 'script-error' && /500/.test(n.message)));
  const run = explore(quest(CODE));
  assert.deepEqual(run.scriptErrors, []);
  assert.deepEqual(run.finishes.never, []);
});

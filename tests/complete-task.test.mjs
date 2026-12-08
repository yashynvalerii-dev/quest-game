// «По сценарию (кубиком)» (owner 2026-12-08, D-037): the scenario completes a task's objective — Wherigo's
// Task.Complete, Skyrim's SetObjectiveCompleted. The scenario department's case: three scrap metal to the trader.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';
import {logicFindings} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';

const at = {kind: 'circle', lat: 50, lon: 10, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, checks = [{kind: 'script'}]) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-c', title: 'c', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [], participants: [],
  activities: [{id: 'a1', title: 'Сбор металлолома', start: 't1'}],
  nodes: [{id: 't1', type: 'task', activity: 'a1', title: 'Металлолом', text: 'Принеси торговцу 3 металлолома', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: checks}},
    {id: 'f1', type: 'finish', activity: 'a1', text: 'Готово'}],
  edges: [{from: 't1', to: 'f1'}], zones: [],
  items: [{id: 'scrap', title: 'Металлолом', props: {}}],
  characters: [{id: 'npc1', title: 'Торговец', place: at, commands: [{id: 'give3', title: 'Отдать 3 металлолома'}]}], script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));
function play(q, events) {
  let st = newGame(q, 'p'); let t = T; const notes = [];
  for (const ev of [{type: 'start'}, ...events]) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const CODE = `onStart(function () { spawn("scrap", "player"); spawn("scrap", "player"); spawn("scrap", "player"); });
onCommand("npc1", "give3", function () { if (takeOf("scrap", 3)) { completeTask("t1"); } else { say("Нужно 3"); } });`;
const give = {type: 'command', obj: 'npc1', command: 'give3'};

test('the scenario completes the task: three scrap given to the trader; the task card says it counts as you do it', () => {
  const q = quest(CODE);
  const fresh = play(q, []);
  assert.ok(fresh.st.active.t1);
  const r = play(q, [...near, give]);
  assert.ok(r.st.done.t1 && !r.st.done.t1.failed);
  assert.ok(r.notes.some(n => n.type === 'checked' && n.kind === 'script'));
  assert.equal(Object.values(r.st.items).filter(v => v.tpl === 'scrap').length, 0);
});

test('not active / no «по сценарию» check — an error, and nothing of the reaction stays', () => {
  const q = quest(CODE, [{kind: 'gps', confirm: 'Я здесь'}]);
  q.nodes[0].place = at;
  const r = play(q, [...near, give]);
  assert.ok(!r.st.done.t1);
  assert.equal(Object.values(r.st.items).filter(v => v.tpl === 'scrap' && v.at === 'player').length, 3); // takeOf undone
  assert.ok(r.notes.some(n => n.type === 'script-error' && /no «по сценарию» check/.test(n.message)));
  const six = CODE.replace('spawn("scrap", "player"); });', 'spawn("scrap", "player"); spawn("scrap", "player"); spawn("scrap", "player"); spawn("scrap", "player"); });');
  const after = play(quest(six), [...near, give, give]); // the task is already done — the second time it is not active
  assert.ok(after.notes.some(n => n.type === 'script-error' && /not active/.test(n.message)));
});

test('together with GPS: both are needed; the validator, the analyzer and the robot know the check', () => {
  const q = quest(CODE, [{kind: 'gps', confirm: 'Я здесь'}, {kind: 'script'}]);
  q.nodes[0].place = at;
  const r = play(q, [...near, give]);
  assert.ok(!r.st.done.t1); // only the scenario's part
  assert.equal(r.st.active.t1.checks.script, 'ok');
  assert.ok(play(q, [...near, give, {type: 'confirm', node: 't1'}]).st.done.t1);
  assert.deepEqual(validateQuest(quest(CODE)).issues.filter(i => i.level === 'error'), []);
  assert.ok(logicFindings(quest(CODE, [{kind: 'gps', confirm: 'x'}]), CODE).some(f => f.code === 'an.complete-no-check'));
  assert.ok(logicFindings(quest(CODE), 'onStart(function () { completeTask("t9"); });').some(f => f.code === 'an.complete-no-task'));
  const robot = explore(quest(CODE));
  assert.ok(robot.finishes.reached.includes('f1'));
});

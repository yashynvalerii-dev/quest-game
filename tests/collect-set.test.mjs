// «Собери набор» (owner 2026-12-08, D-040): a collect objective — checked when the task opens and whenever a thing of
// the class comes (Skyrim GetItemCount at the stage start + OnItemAdded; WoW counts what is already in the bags).
// «Принеси» stays the hand-in of §3.2 (complete-task.test.mjs). The scenario department's table — one test per row.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply} from '../public/engine/game.js';
import {logicFindings, unguardedCompletes} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';
import '../public/vendor/js-interpreter.js';

const at = {kind: 'circle', lat: 50, lon: 10, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-s', title: 's', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [{id: 'paid', kind: 'number', initial: 0}], participants: [],
  activities: [{id: 'a1', title: 'Сбор металлолома', start: 't1', launch: 'block'}],
  nodes: [{id: 't1', type: 'task', activity: 'a1', title: 'Металлолом', text: 'Собери 3 металлолома', revision: 1, show: {mode: 'text'},
    checks: {need: 'all', list: [{kind: 'script'}]}},
  {id: 'f1', type: 'finish', activity: 'a1', text: 'Готово'}],
  edges: [{from: 't1', to: 'f1'}], zones: [],
  items: [{id: 'scrap', title: 'Металлолом', props: {}}, {id: 'bolt', title: 'Болт', props: {}}],
  characters: [{id: 'npc1', title: 'Торговец', place: at, commands: [{id: 'job', title: 'Взять поручение'}, {id: 'buy', title: 'Купить'},
    {id: 'sell', title: 'Продать'}, {id: 'buy3', title: 'Купить три'}]}], script: {code}});
// the recipe §3.4: one check, called when the task opens and when a scrap comes; the reward once, on completion
const RECIPE = `
function checkSet() { if (taskOpen("t1") && countOf("scrap") >= 3) { completeTask("t1"); } }
onOpen("t1", function () { checkSet(); });
onGet("scrap", function () { checkSet(); });
onDone("t1", function () { add("paid", 1); });
onCommand("npc1", "job", function () { startActivity("a1"); });
onCommand("npc1", "buy", function () { spawn("scrap", "player"); });
onCommand("npc1", "buy3", function () { spawn("scrap", "player"); spawn("scrap", "player"); spawn("scrap", "player"); });
onCommand("npc1", "sell", function () { takeOf("scrap", 1); });`;
const cmd = c => ({type: 'command', obj: 'npc1', command: c});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events, st0 = null) {
  let st = st0 ?? newGame(q, 'p'); let t = T; const notes = [];
  const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));
  for (const ev of st0 ? events : [{type: 'start'}, ...near, ...events]) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, errors: notes.filter(n => n.type === 'script-error')};
}
const scraps = st => Object.values(st.items).filter(v => v.tpl === 'scrap' && v.at === 'player').length;

test('row 1: three scrap found before the task — completed right when the task is taken', () => {
  const r = play(quest(RECIPE), [cmd('buy'), cmd('buy'), cmd('buy'), cmd('job')]);
  assert.deepEqual(r.errors, []);
  assert.ok(r.st.done.t1 && !r.st.done.t1.failed);
  assert.equal(r.st.vars.paid, 1);
  assert.equal(scraps(r.st), 3, '«Собери» does not take the things');
});

test('row 2–3: two scrap — the task waits; the third (bought) completes it', () => {
  const q = quest(RECIPE);
  let r = play(q, [cmd('buy'), cmd('buy'), cmd('job')]);
  assert.ok(r.st.active.t1 && !r.st.done.t1);
  r = play(q, [cmd('buy'), cmd('buy'), cmd('job'), cmd('buy')]);
  assert.ok(r.st.done.t1);
  assert.deepEqual(r.errors, []);
});

test('row 4: scrap found with no task — plain loot, no error', () => {
  const r = play(quest(RECIPE), [cmd('buy'), cmd('buy'), cmd('buy'), cmd('buy')]);
  assert.deepEqual(r.errors, []);
  assert.equal(scraps(r.st), 4);
  assert.ok(!r.st.done.t1);
});

test('row 5: a scrap after completion — no second completion, no second reward; several at once — once', () => {
  const q = quest(RECIPE);
  let r = play(q, [cmd('job'), cmd('buy3'), cmd('buy'), cmd('buy3')]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.st.vars.paid, 1);
  assert.equal(r.notes.filter(n => n.type === 'checked' && n.kind === 'script').length, 1);
});

test('row 6: sold before the task — the backpack as it is counts; sold after — the task stays done', () => {
  const q = quest(RECIPE);
  let r = play(q, [cmd('buy'), cmd('buy'), cmd('buy'), cmd('sell'), cmd('job')]);
  assert.ok(r.st.active.t1 && !r.st.done.t1, 'two left — waits');
  r = play(q, [cmd('job'), cmd('buy3'), cmd('sell'), cmd('sell')]);
  assert.ok(r.st.done.t1 && !r.st.done.t1.failed, '«Собери»: reaching the count is the objective');
});

test('F5: the state saved halfway (two scrap, the task open) goes on after a reload', () => {
  const q = quest(RECIPE);
  const half = play(q, [cmd('job'), cmd('buy'), cmd('buy')]);
  const saved = JSON.parse(JSON.stringify(half.st));
  const r = play(q, [cmd('buy')], saved);
  assert.ok(r.st.done.t1);
  assert.equal(r.st.vars.paid, 1);
});

test('a declared thing of the class answers «любой предмет класса» too; taskOpen reads only', () => {
  const q = {...quest(`onGet("scrap", function () { add("paid", 1); });
    onStart(function () { set("paid", taskOpen("t1") ? 100 : 0); });`), items: [{id: 'scrap', title: 'Металлолом', props: {}},
    {id: 's1', of: 'scrap', start: {where: 'nowhere'}}]};
  q.script.code += 'onCommand("npc1", "buy", function () { give("s1"); });';
  const r = play(q, [cmd('buy')]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.st.vars.paid, 1, 'the task is not open at the start; the declared thing came');
});

test('without the guard: the second scrap of one reaction errors, and the whole reaction rolls back', () => {
  const q = quest(RECIPE.replace('if (taskOpen("t1") && countOf("scrap") >= 3)', 'if (countOf("scrap") >= 3)'));
  const r = play(q, [cmd('job'), cmd('buy3')]);
  assert.ok(r.errors.length, 'completeTask on a closed task');
  assert.equal(scraps(r.st), 0, 'nothing of the purchase stays');
  assert.ok(logicFindings(q, q.script.code).some(f => f.code === 'an.complete-unguarded'));
  assert.ok(explore(q).scriptErrors.length, 'the robot finds it too');
});

// --- the analyzer: the guard of the same task, on the path, through the scenario's own functions ------------------
const parse = code => globalThis.acorn.parse(code, {ecmaVersion: 5});
const ung = code => unguardedCompletes(parse(code), code);

test('analyzer: the recipe is clean — the guard is inside the called function', () => {
  assert.deepEqual(ung(RECIPE), []);
  assert.ok(!logicFindings(quest(RECIPE), RECIPE).some(f => f.code === 'an.complete-unguarded'));
});

test('analyzer: guarded in the caller, completed in the callee — through parameters too', () => {
  assert.deepEqual(ung('function done(s) { completeTask(s); } onGet("scrap", function () { if (taskOpen("t1")) { done("t1"); } });'), []);
  assert.deepEqual(ung('function g(s) { if (taskOpen(s)) { completeTask(s); } } onGet("scrap", function () { g("t1"); });'), []);
  assert.deepEqual(ung('function a(s) { b(s); } function b(x) { completeTask(x); } onGet("scrap", function () { if (taskOpen("t1") && countOf("scrap") > 2) a("t1"); });'), []);
});

test('analyzer: early return, «== true», the else of «!taskOpen» — guards; the ternary too', () => {
  assert.deepEqual(ung('onGet("scrap", function () { if (!taskOpen("t1")) { return; } completeTask("t1"); });'), []);
  assert.deepEqual(ung('onGet("scrap", function () { if (taskOpen("t1") == true) { completeTask("t1"); } });'), []);
  assert.deepEqual(ung('onGet("scrap", function () { if (!taskOpen("t1")) { say("x"); } else { completeTask("t1"); } });'), []);
  assert.deepEqual(ung('onGet("scrap", function () { taskOpen("t1") && completeTask("t1"); });'), []);
  assert.deepEqual(ung('onGet("scrap", function () { if (!taskOpen("t1")) { error("нет"); } completeTask("t1"); });'), []);
});

test('analyzer: a guard of another task, a guard somewhere off the path, none — warnings', () => {
  const one = r => assert.deepEqual(r.map(x => x.step), ['t1']);
  one(ung('onGet("scrap", function () { if (taskOpen("t2")) { completeTask("t1"); } });'));
  one(ung('onGet("scrap", function () { if (taskOpen("t1")) { say("ok"); } completeTask("t1"); });'));
  one(ung('function g() { var x = taskOpen("t1"); completeTask("t1"); } onGet("scrap", function () { g(); });'));
  one(ung('onGet("scrap", function () { if (taskOpen("t1") || countOf("scrap") > 2) { completeTask("t1"); } });'));
  one(ung('onGet("scrap", function () { if (!taskOpen("t1")) { completeTask("t1"); } });'));
  one(ung('function g(s) { if (taskOpen("t2")) completeTask(s); } onGet("scrap", function () { g("t1"); });'));
  // other events: the hand-in at a button is §3.2 and is not flagged; recursion does not hang
  assert.deepEqual(ung('onCommand("npc1", "give3", function () { if (takeOf("scrap", 3)) completeTask("t1"); });'), []);
  assert.deepEqual(ung('function f() { f(); } onGet("scrap", function () { f(); });'), []);
});

test('the robot does not submit a «По сценарию» check (QA 2026-12-09: false no-such-check)', () => {
  const r = explore(quest(RECIPE));
  assert.ok(!(r.refused || []).some(x => x.reason === 'no-such-check'));
  assert.deepEqual(r.scriptErrors, []);
});

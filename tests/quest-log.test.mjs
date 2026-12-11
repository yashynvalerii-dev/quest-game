// «Журнал поручений» (owner 2026-12-08, D-043): objective counters that go up and down (WoW «Металлолом 2/3»), the
// reversible «готово к сдаче», abandon from the card (WoW / ESO «Abandon quest») with one penalty whichever way.
// The scenario department's requirements — one test each; the teaching quest: accept at the trader, collect, hand in.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';
import {logicFindings} from '../public/editor/analyze.js';

const here = {kind: 'circle', lat: 50, lon: 10, radiusM: 30, playerRadiusM: 10, exitBufferPct: 15};
const RECIPE = `
function count() { setProgress("t1", "Собрано металлолома", countOf("scrap"), 3); setProgress("t1", "Болты", countOf("bolt"), 1); }
onOpen("t1", function () { count(); });
onGet("scrap", function () { count(); });   onLose("scrap", function () { count(); });
onGet("bolt", function () { count(); });    onLose("bolt", function () { count(); });
onCommand("npc", "job", function () { startActivity("a1"); });
onCommand("npc", "refuse", function () { failActivity("a1"); });
onCommand("npc", "hand", function () {
  if (taskOpen("t1") && countOf("scrap") >= 3 && countOf("bolt") >= 1) { takeOf("scrap", 3); takeOf("bolt", 1); completeTask("t1"); } });
onCommand("npc", "scrap", function () { spawn("scrap", "player"); });
onCommand("npc", "bolt", function () { spawn("bolt", "player"); });
onCommand("npc", "sell", function () { takeOf("scrap", 1); });
onActivityEnd("a1", function (step) { if (step === "done") add("coins", 30); if (step === "failed") add("rep", -5); });`;
const quest = (extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-l', title: 'l', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, participants: [],
  vars: [{id: 'coins', kind: 'number', initial: 0}, {id: 'rep', kind: 'number', initial: 0}],
  activities: [{id: 'a1', title: 'Сбор металлолома', start: 't1', launch: 'block', customer: 'npc', reward: '30 монет',
    abandon: true, abandonText: 'Репутация у торговца −5', ...extra}],
  nodes: [{id: 't1', type: 'task', activity: 'a1', title: 'Металлолом для торговца', text: 'Собери и принеси', revision: 1,
    show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'script'}]}}, {id: 'f1', type: 'finish', activity: 'a1', text: 'Спасибо!'}],
  edges: [{from: 't1', to: 'f1'}], zones: [],
  items: [{id: 'scrap', title: 'Металлолом', props: {}}, {id: 'bolt', title: 'Болт', props: {}}],
  characters: [{id: 'npc', title: 'Торговец', place: here,
    commands: ['job', 'refuse', 'hand', 'scrap', 'bolt', 'sell'].map(id => ({id, title: id}))}], script: {code: RECIPE}});
const cmd = c => ({type: 'command', obj: 'npc', command: c});
const near = {type: 'gps', lat: 50, lon: 10, accuracy: 3};
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events, st0 = null) {
  let st = st0 ?? newGame(q, 'p'); let t = st0 ? st0.lastAt ?? T + 600000 : T; const notes = [];
  for (const ev of st0 ? events : [{type: 'start'}, near, near, near, ...events]) { const r = apply(q, st, {...ev, at: (t += 2000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, errors: notes.filter(n => n.type === 'script-error'), refused: notes.filter(n => n.type === 'refused').map(n => n.reason)};
}
const card = (q, st) => viewOf(q, st).activities.find(a => a.id === 'a1');
const lines = (q, st) => card(q, st).tasks.find(x => x.id === 't1')?.progress.map(l => `${l.label} ${l.n}/${l.of}`);

test('the card: customer, reward, abandon text; counters set when the task opens — from what is in the backpack', () => {
  const q = quest();
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  assert.deepEqual(logicFindings(q, q.script.code).filter(f => f.level === 'error'), []);
  const r = play(q, [cmd('scrap'), cmd('job')]);
  assert.deepEqual(r.errors, []);
  const c = card(q, r.st);
  assert.equal(c.customer, 'Торговец'); assert.equal(c.reward, '30 монет'); assert.equal(c.abandon, true);
  assert.equal(c.abandonText, 'Репутация у торговца −5');
  assert.deepEqual(lines(q, r.st), ['Собрано металлолома 1/3', 'Болты 0/1']);
  assert.deepEqual(viewOf(q, r.st).items.find(i => i.id === 't1').progress.map(l => l.n), [1, 0], 'the «Сейчас» card shows them too');
});

test('several counters, each up and down on its own', () => {
  const q = quest();
  const r = play(q, [cmd('job'), cmd('scrap'), cmd('scrap'), cmd('bolt'), cmd('sell')]);
  assert.deepEqual(lines(q, r.st), ['Собрано металлолома 1/3', 'Болты 1/1']);
});

test('«готово к сдаче»: told once when it comes, reversible when a thing is lost; no completion, no reward', () => {
  const q = quest();
  let r = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('scrap')]);
  assert.equal(r.notes.filter(n => n.type === 'task-ready').length, 1, 'the fourth scrap does not repeat it');
  assert.ok(card(q, r.st).tasks[0].ready);
  assert.equal(viewOf(q, r.st).popups.find(p => p.kind === 'ready')?.customer, 'Торговец');
  assert.ok(r.st.active.t1 && !r.st.done.t1); assert.equal(r.st.vars.coins, 0);
  r = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('sell')]);
  assert.equal(r.notes.filter(n => n.type === 'task-unready').length, 1);
  assert.ok(!card(q, r.st).tasks[0].ready);
  assert.ok(r.st.active.t1, 'still running — no need to take it again');
  assert.deepEqual(r.st.diary.filter(d => d.kind === 'ready' || d.kind === 'unready').map(d => d.kind), ['ready', 'unready']);
});

test('the hand-in at the trader: the backpack is checked again; the reward once', () => {
  const q = quest();
  let r = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('sell'), cmd('hand')]);
  assert.ok(r.st.active.t1, 'sold one after «готово» — the hand-in does not pass');
  r = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('hand'), cmd('hand')]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.st.acts.a1.state, 'done');
  assert.equal(r.st.vars.coins, 30);
  assert.equal(card(q, r.st).tasks[0].done, 'ok');
});

test('abandon from the card: confirmed by the player, the activity fails, one penalty; then refused both ways', () => {
  const q = quest();
  const r = play(q, [cmd('job'), cmd('scrap'), {type: 'abandon', activity: 'a1'}, {type: 'abandon', activity: 'a1'}, cmd('refuse')]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.st.acts.a1.state, 'failed'); assert.equal(r.st.acts.a1.reason, 'abandon');
  assert.equal(r.st.vars.rep, -5, 'one penalty');
  assert.ok(r.refused.includes('not-running'));
  // at the trader first, then the card: the same single penalty
  const n = play(q, [cmd('job'), cmd('refuse'), {type: 'abandon', activity: 'a1'}]);
  assert.equal(n.st.vars.rep, -5);
});

test('abandon is refused where the scenario does not allow it from the card', () => {
  const q = quest({abandon: undefined, abandonText: undefined});
  const r = play(q, [cmd('job'), {type: 'abandon', activity: 'a1'}]);
  assert.ok(r.refused.includes('no-abandon'));
  assert.equal(r.st.acts.a1.state, 'running');
  assert.equal(card(q, r.st).abandon, false);
});

test('F5: counters and «готово» come back from the saved game', () => {
  const q = quest();
  const half = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap')]);
  const saved = JSON.parse(JSON.stringify(half.st));
  assert.deepEqual(lines(q, saved), ['Собрано металлолома 3/3', 'Болты 1/1']);
  assert.ok(card(q, saved).tasks[0].ready);
  const r = play(q, [cmd('hand')], saved);
  assert.equal(r.st.vars.coins, 30);
});

test('a counter of a closed task is left alone; of a missing task — an error; the build checks the customer', () => {
  const q = quest();
  const r = play(q, [cmd('scrap')]); // the task is not taken — onGet sets nothing, and no error
  assert.deepEqual(r.errors, []);
  assert.equal(r.st.progress?.t1, undefined);
  const bad = {...quest(), script: {code: 'onStart(function () { setProgress("nope", "x", 1, 2); });'}};
  assert.ok(play(bad, []).errors.length);
  assert.ok(logicFindings(bad, bad.script.code).some(f => f.code === 'an.task-open-no-task'));
  assert.ok(validateQuest(quest({customer: 'ghost'})).issues.some(i => i.code === 'activity.customer'));
});

test('the hand-in does not flash «снова не хватает»: the things leave after the task is completed', () => {
  const q = quest();
  const r = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('hand')]);
  assert.deepEqual(r.st.diary.filter(d => d.kind === 'unready'), []);
});

test('the counter is shown not above the goal; the real count stays for the logic (QA 2026-12-09: 5/3)', () => {
  const q = quest();
  for (const [k, want] of [[0, 0], [2, 2], [3, 3], [5, 3]]) {
    const r = play(q, [...Array.from({length: k}, () => cmd('scrap')), cmd('bolt'), cmd('job')]);
    const l = card(q, r.st).tasks[0].progress[0];
    assert.equal(l.shown, want); assert.equal(l.n, k);
  }
  const r = play(q, [cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('bolt'), cmd('job'), cmd('sell'), cmd('sell'), cmd('sell')]);
  assert.ok(!card(q, r.st).tasks[0].ready, '5 → 2: not ready any more');
});

test('«Ознакомлен»: a closed notification stays closed after a reload; the result and the history stay', () => {
  const q = quest();
  const done = play(q, [cmd('job'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap'), cmd('hand')]);
  const a = card(q, done.st);
  const id = `act:a1@${a.at}`;
  const r = play(q, [{type: 'dismiss', id}], JSON.parse(JSON.stringify(done.st)));
  const saved = JSON.parse(JSON.stringify(r.st));
  assert.deepEqual(viewOf(q, saved).dismissed, [id]);
  assert.equal(saved.acts.a1.state, 'done');
  assert.ok(saved.diary.some(d => d.kind === 'finish'));
  assert.ok(play(q, [{type: 'dismiss', id: ''}], saved).refused.includes('no-id'));
});

test('the card has its own history, newest first, without other activities', () => {
  const q = quest();
  q.activities.push({id: 'a2', title: 'Другое', start: 't9', launch: 'block'});
  q.nodes.push({id: 't9', type: 'task', activity: 'a2', title: 'Чужое', text: 'z', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'script'}]}});
  q.script.code += 'onCommand("npc", "other", function () { startActivity("a2"); });';
  q.characters[0].commands.push({id: 'other', title: 'o'});
  const r = play(q, [cmd('job'), cmd('other'), cmd('bolt'), cmd('scrap'), cmd('scrap'), cmd('scrap')]);
  const h = card(q, r.st).story;
  assert.ok(h.length >= 2);
  assert.ok(h.every(d => d.title !== 'Чужое'));
  assert.ok(h[0].at >= h.at(-1).at, 'newest first');
  assert.ok(h.some(d => d.kind === 'ready'));
});

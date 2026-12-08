// A zone is a trigger for things too (owner 2026-12-08, D-041): «когда предмет попал в зону / покинул зону» — as
// Unity's OnTriggerEnter, Godot's body_entered. The scenario department's case: leave a sample in an anomaly, wait,
// take the same sample back changed. Time is remembered on the thing (Stardew Valley's machines), not a timer each.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply} from '../public/engine/game.js';
import {logicFindings} from '../public/editor/analyze.js';

const here = {kind: 'circle', lat: 50, lon: 10, radiusM: 30, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-z', title: 'z', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, participants: [], activities: [], nodes: [], edges: [],
  vars: [{id: 's', kind: 'text', initial: ''}, {id: 'log', kind: 'text', initial: ''}],
  zones: [{id: 'anom', title: 'Аномалия', place: here}, {id: 'oven', title: 'Печь', place: here}],
  items: [{id: 'sample', title: 'Образец', props: {since: 0, dose: 0, charged: false}}],
  characters: [{id: 'npc', title: 'Учёный', place: here, commands: ['buy', 'put', 'oven', 'back', 'again', 'burn'].map(id => ({id, title: id}))}],
  script: {code: `
onCommand("npc", "buy", function () { set("s", spawn("sample", "player")); });
onCommand("npc", "put", function () { place(get("s"), "anom"); });
onCommand("npc", "again", function () { place(get("s"), "anom"); });
onCommand("npc", "oven", function () { place(get("s"), "oven"); });
onCommand("npc", "back", function () { give(get("s")); });
onCommand("npc", "burn", function () { destroy(get("s")); });
${code}`}, ...extra});
const cmd = c => ({type: 'command', obj: 'npc', command: c});
const near = {type: 'gps', lat: 50, lon: 10, accuracy: 3};
const T = Date.UTC(2026, 0, 3, 10, 0);
const MIN = 60000;
// [minutes from the start, event]
function play(q, steps, st0 = null) {
  let st = st0 ?? newGame(q, 'p'); const notes = [];
  const list = st0 ? steps : [[0, {type: 'start'}], [0.1, near], [0.2, near], [0.3, near], ...steps];
  for (const [m, ev] of list) { const r = apply(q, st, {...ev, at: T + Math.round(m * MIN)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, errors: notes.filter(n => n.type === 'script-error'), log: st.vars.log};
}
const LOG = `
onItemEnter("anom", function (step) { set("log", get("log") + "+A:" + step); });
onItemExit("anom", function (step) { set("log", get("log") + "-A:" + step); });
onItemEnter("oven", function (step) { set("log", get("log") + "+O:" + step); });`;

test('the handler gets the very thing; placed — in, taken back — out; destroyed — out', () => {
  const r = play(quest(LOG), [[1, cmd('buy')], [2, cmd('put')], [3, cmd('back')], [4, cmd('put')], [5, cmd('burn')]]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.log, '+A:sample#1-A:sample#1+A:sample#1-A:sample#1');
});

test('placed in the same place again — no false event; zone to zone — out of A, then into B', () => {
  const r = play(quest(LOG), [[1, cmd('buy')], [2, cmd('put')], [3, cmd('again')], [4, cmd('oven')]]);
  assert.equal(r.log, '+A:sample#1-A:sample#1+O:sample#1');
});

test('a thing lying in the zone from the start gives no event; the backpack events stay as they were', () => {
  const q = quest(LOG + 'onGet("sample", function (step) { set("log", get("log") + "got"); });',
    {items: [{id: 'sample', title: 'Образец', props: {}}, {id: 'x1', of: 'sample', start: {where: 'step', step: 'anom'}}]});
  q.script.code += 'onCommand("npc", "take1", function () { give("x1"); });';
  q.characters[0].commands.push({id: 'take1', title: 't'});
  const r = play(q, [[1, cmd('take1')]]);
  assert.equal(r.log, '-A:x1got');
});

// the recipes §3.6: continuous (10 minutes without a break) and cumulative (4 + 6 minutes)
const CONT = `
onItemEnter("anom", function (step) { setProp(step, "since", now()); });
onItemExit("anom", function (step) { if (now() - prop(step, "since") >= 600000) { setProp(step, "charged", true); } });`;
const CUM = `
onItemEnter("anom", function (step) { setProp(step, "since", now()); });
onItemExit("anom", function (step) {
  setProp(step, "dose", prop(step, "dose") + (now() - prop(step, "since")));
  if (prop(step, "dose") >= 600000) { setProp(step, "charged", true); } });`;
const charged = st => st.items['sample#1'].props.charged;

test('continuous: 10 minutes in a row — changed; 4 + 6 with a break — not', () => {
  assert.equal(charged(play(quest(CONT), [[1, cmd('buy')], [2, cmd('put')], [12, cmd('back')]]).st), true);
  assert.equal(charged(play(quest(CONT), [[1, cmd('buy')], [2, cmd('put')], [6, cmd('back')], [7, cmd('put')], [13, cmd('back')]]).st), false);
});

test('cumulative: 4 + 6 minutes — changed; 4 + 5 — not yet', () => {
  assert.equal(charged(play(quest(CUM), [[1, cmd('buy')], [2, cmd('put')], [6, cmd('back')], [7, cmd('put')], [13, cmd('back')]]).st), true);
  assert.equal(charged(play(quest(CUM), [[1, cmd('buy')], [2, cmd('put')], [6, cmd('back')], [7, cmd('put')], [12, cmd('back')]]).st), false);
});

test('each thing keeps its own time; the class and the other things do not change', () => {
  const q = quest(CONT);
  q.script.code += 'onCommand("npc", "buy2", function () { spawn("sample", "player"); });';
  q.characters[0].commands.push({id: 'buy2', title: 'b'});
  const r = play(q, [[1, cmd('buy')], [1.5, cmd('buy2')], [2, cmd('put')], [12, cmd('back')]]);
  assert.equal(r.st.items['sample#1'].props.charged, true);
  assert.equal(r.st.items['sample#2'].props.charged, false);
  assert.deepEqual(q.items[0].props, {since: 0, dose: 0, charged: false});
});

test('F5 while the sample lies in the zone: the time is kept; the changed thing is readable after it is taken', () => {
  const q = quest(CONT + 'onGet("sample", function (step) { set("log", prop(step, "charged") ? "заряжен" : "обычный"); });');
  const half = play(q, [[1, cmd('buy')], [2, cmd('put')]]);
  const saved = JSON.parse(JSON.stringify(half.st));
  const r = play(q, [[12, cmd('back')]], saved);
  assert.deepEqual(r.errors, []);
  assert.equal(charged(r.st), true);
  assert.equal(r.log, 'заряжен', 'onItemExit runs before onGet: the change is there when the thing comes');
});

test('analyzer: the zone of the event must exist; the recipes are clean', () => {
  const bad = quest('onItemEnter("nowhere", function (step) {});');
  assert.ok(logicFindings(bad, bad.script.code).some(f => f.code === 'an.no-zone'));
  for (const code of [CONT, CUM, LOG]) {
    const q = quest(code);
    assert.deepEqual(logicFindings(q, q.script.code).filter(f => f.level === 'error'), []);
  }
});

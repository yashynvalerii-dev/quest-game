// D-078 (owner 14.12): three states of a button — hidden / unavailable with a reason (grey, the reason next to it) /
// available. Acceptance: before installing the decoder «Взломать · нужен декодер», after it the same button starts Net.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, COMMAND_REASON_LIMIT} from '../public/engine/game.js';
import {logicFindings} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const quest = code => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-cs', title: 'cs', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'term', title: 'Терминал', place: Z, visible: true, icon: '🖥', text: 'Старый терминал.',
    commands: [{id: 'install', title: 'Установить декодер'}, {id: 'hack', title: 'Взломать'}, {id: 'secret', title: 'Тайник'}]}],
  script: {code},
});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const gps = (lat, lon) => ({type: 'gps', lat, lon, accuracy: 3});
const walkIn = from => [0, 1, 2, 3].map(i => [from + i * 1000, gps(50.0001, 10.0)]);
const press = (ms, cmd) => [ms, {type: 'command', obj: 'term', command: cmd}];
const SLICE = `
onStart(function () {
  setCommand("term", "hack", {enabled: false, reason: "нужен декодер"});
  setCommand("term", "secret", {hidden: true});
});
onCommand("term", "install", function () { setCommand("term", "hack", {enabled: true}); setCommand("term", "install", {hidden: true}); });
onCommand("term", "hack", function () { add("n", 1); minigame("взлом", "net"); });`;
const card = r => r.view.near.find(x => x.kind === 'zone');

test('unavailable: the button is shown with its reason, hidden is gone, a press is refused', () => {
  const r = play(quest(SLICE), [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'hack')]);
  const cmds = card(r).commands;
  assert.deepEqual(cmds.map(c => c.id), ['install', 'hack']);
  assert.equal(cmds.find(c => c.id === 'hack').off, 'нужен декодер');
  assert.equal(cmds.find(c => c.id === 'install').off, undefined);
  assert.equal(r.st.vars.n, 0);
  assert.equal(r.st.mini ?? null, null);
  assert.ok(r.notes.some(n => n.reason === 'command-off'));
});

test('acceptance: after installing the decoder the same button starts Net, the reason is gone', () => {
  const r = play(quest(SLICE), [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'install'), press(7000, 'hack')]);
  const hack = card(r).commands.find(c => c.id === 'hack');
  assert.equal('off' in hack, false);
  assert.deepEqual(card(r).commands.map(c => c.id), ['hack']);
  assert.equal(r.st.vars.n, 1);
  assert.equal(r.st.mini?.kind, 'net');
});

test('unavailable without a reason: shown grey with an empty reason; a long reason is cut', () => {
  const long = 'x'.repeat(COMMAND_REASON_LIMIT + 20);
  const q = quest(`onStart(function () { setCommand("term", "hack", {enabled: false}); setCommand("term", "install", {enabled: false, reason: "${long}"}); });`);
  const r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  const cmds = card(r).commands;
  assert.equal(cmds.find(c => c.id === 'hack').off, '');
  assert.equal(cmds.find(c => c.id === 'install').off.length, COMMAND_REASON_LIMIT);
});

test('the old switch keeps its behaviour: disableCommand hides, enableCommand shows', () => {
  const q = quest(`onStart(function () { disableCommand("term", "hack"); });`);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(card(r).commands.some(c => c.id === 'hack'), false);
  const q2 = quest(`onStart(function () { setCommand("term", "hack", {enabled: false, reason: "r"}); enableCommand("term", "hack"); });`);
  r = play(q2, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal('off' in card(r).commands.find(c => c.id === 'hack'), false);
});

test('bad options are an error the lab shows; the analyzer knows setCommand', () => {
  const q = quest(`onStart(function () { setCommand("term", "hack", {}); });`);
  const r = play(q, [[0, {type: 'start'}]]);
  assert.ok(r.notes.some(n => n.type === 'script-error' || n.type === 'error' || /setCommand/.test(JSON.stringify(n))));
  const code = `onStart(function () { setCommand("term", "nope", {enabled: true}); });`;
  assert.ok(logicFindings(quest(code), code).some(x => x.code === 'an.no-command'));
});

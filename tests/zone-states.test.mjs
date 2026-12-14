// D-078 доп. (owner 14.12 13:33): a zone's state table — label, card text and buttons per story state; setZoneState
// switches it; the scenario's setCommand lasts until the zone changes state; zones without a table are unchanged;
// the editor's preview draws the very card of the game (zoneCard + nearCard).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, zoneCard} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const STATES = {
  new: {label: 'нужен декодер', text: 'Терминал без питания.', cmds: {install: 'on', hack: {off: 'нужен декодер'}}},
  active: {label: 'готов к взлому', text: 'Декодер подключён.', cmds: {install: 'hidden', hack: 'on'}},
  done: {label: 'взломан', text: 'Дверь открыта.', cmds: {install: 'hidden', hack: {off: 'Уже взломан'}}},
};
const quest = (code, states = STATES) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-zs', title: 'zs', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'term', title: 'Терминал', place: Z, visible: true, icon: '🖥', text: 'Старый терминал.',
    commands: [{id: 'install', title: 'Установить декодер'}, {id: 'hack', title: 'Взломать'}], ...(states ? {states} : {})}],
  script: {code},
});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const walkIn = from => [0, 1, 2, 3].map(i => [from + i * 1000, {type: 'gps', lat: 50.0001, lon: 10.0, accuracy: 3}]);
const press = (ms, cmd) => [ms, {type: 'command', obj: 'term', command: cmd}];
const SLICE = `
onCommand("term", "install", function () { setZoneState("term", "active"); });
onCommand("term", "hack", function () { minigame("взлом", "net"); });
onMinigameEnd("взлом", function (result) { if (result === "solved") setZoneState("term", "done"); });`;
const card = r => r.view.near.find(x => x.kind === 'zone');
const look = c => ({label: c.stateLabel, text: c.text, cmds: c.commands.map(x => `${x.id}${'off' in x ? `·${x.off}` : ''}`)});

test('the table validates; bad tables are refused', () => {
  assert.equal(JSON.stringify(validateQuest(quest(SLICE))).includes('zone.states'), false);
  for (const bad of [{later: {}}, {new: {cmds: {nope: 'on'}}}, {new: {cmds: {hack: 'maybe'}}}, {new: {cmds: {hack: {off: 'x'.repeat(61)}}}}]) {
    assert.ok(JSON.stringify(validateQuest(quest(SLICE, bad))).includes('zone.states'), JSON.stringify(bad));
  }
});

test('the whole transition: need decoder → ready → hacked, by setZoneState alone', () => {
  const q = quest(SLICE);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.deepEqual(look(card(r)), {label: 'нужен декодер', text: 'Терминал без питания.', cmds: ['install', 'hack·нужен декодер']});
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'hack')]);
  assert.equal(r.st.mini ?? null, null, 'a grey button starts nothing');
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'install')]);
  assert.deepEqual(look(card(r)), {label: 'готов к взлому', text: 'Декодер подключён.', cmds: ['hack']});
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'install'), press(7000, 'hack')]);
  assert.equal(r.st.mini?.kind, 'net');
  // gave up → still ready, a second try is possible
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'install'), press(7000, 'hack'), [8000, {type: 'minigame-end', name: 'взлом', result: 'gaveup'}], press(9000, 'hack')]);
  assert.equal(r.st.zones.term.story, 'active'); assert.equal(r.st.mini?.kind, 'net');
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'install'), press(7000, 'hack'), [8000, {type: 'minigame-end', name: 'взлом', result: 'solved'}]]);
  assert.deepEqual(look(card(r)), {label: 'взломан', text: 'Дверь открыта.', cmds: ['hack·Уже взломан']});
});

test('setCommand lasts until the zone changes state (owner 13:33), and wins inside the state', () => {
  const code = `onStart(function () { setCommand("term", "install", {enabled: false, reason: "нет питания"}); });
    onCommand("term", "hack", function () { setZoneState("term", "active"); });`;
  const q = quest(code, {...STATES, new: {...STATES.new, cmds: {install: 'on', hack: 'on'}}});
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.deepEqual(look(card(r)).cmds, ['install·нет питания', 'hack']);
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000, 'hack')]);
  assert.deepEqual(look(card(r)).cmds, ['hack'], 'the table of the new state decides');
  assert.equal(Object.keys(r.st.cmds || {}).length, 0);
});

test('setZoneState to the same state keeps the override; a zone without a table keeps it always', () => {
  let q = quest(`onStart(function () { setCommand("term", "hack", {hidden: true}); setZoneState("term", "new"); });`);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.deepEqual(look(card(r)).cmds, ['install']);
  q = quest(`onStart(function () { setCommand("term", "hack", {enabled: false, reason: "r"}); setZoneState("term", "active"); });`, null);
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.deepEqual(look(card(r)).cmds, ['install', 'hack·r']);
  assert.equal(card(r).text, 'Старый терминал.');
  assert.equal('stateLabel' in card(r), false);
});

test('the preview draws the very card of the game for each state', () => {
  const q = quest(SLICE);
  const games = {new: [], active: [press(6000, 'install')], done: [press(6000, 'install'), press(7000, 'hack'), [8000, {type: 'minigame-end', name: 'взлом', result: 'solved'}]]};
  for (const [story, extra] of Object.entries(games)) {
    const r = play(q, [[0, {type: 'start'}], ...walkIn(1000), ...extra]);
    const st = newGame(q, 'preview'); // as the editor does: a throwaway state, the zone «inside» in this story state
    st.zones = {...(st.zones || {}), term: {inside: true, goodSince: null, shown: true, story}}; st.cmds = {};
    const prev = zoneCard(q, st, q.zones[0]);
    assert.deepEqual({...prev, invite: null}, {...card(r), invite: null}, story);
  }
});

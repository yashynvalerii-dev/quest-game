// D-056: who asks — a question from a character's button names that character; {from} wins, {from: null} is neutral.
// The phone shows the character's plate over the line and hides its separate card until the answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
// the scenario department's fork (22:53): «В другой раз» switches «Поговорить» on again, «Да сделаю» keeps it off
const FORK = `
onCommand("npc1", "talk", function () {
  disableCommand("npc1", "talk");
  ask("deal", "Поговоришь с учёным?", ["Да сделаю", "В другой раз"]);
});
onAnswer("deal", function (a) {
  if (a == "В другой раз") enableCommand("npc1", "talk"); else say("Принято");
});
onCommand("npc2", "talk", function () { ask("rumor", "Слышал новости?", ["Да"], null, {from: null}); });
onEnter("gate", function () { ask("radio", "Это Жмот, слышишь?", ["Да"], null, {from: "npc1"}); });
`;
const quest = (code = FORK) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-sp', title: 'sp', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'gate', title: 'Ворота', place: {...Z, lat: 50.02}, visible: true}],
  characters: [{id: 'npc1', title: 'Жмот', icon: '🧔', place: Z, commands: [{id: 'talk', title: 'Поговорить'}]},
    {id: 'npc2', title: 'Сторож', icon: '💂', place: Z, commands: [{id: 'talk', title: 'Поговорить'}]}],
  script: {code},
});
function run(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const near = [0, 1, 2, 3].map(i => [1000 + i * 1000, {type: 'gps', lat: 50.0001, lon: 10.0, accuracy: 3}]);
const talk = (ms, obj = 'npc1') => [ms, {type: 'command', obj, command: 'talk'}];
const answer = (ms, ask, option) => [ms, {type: 'answer', ask, option}];

test('a question from Жмот’s button names Жмот', () => {
  const {view} = run(quest(), [[0, {type: 'start'}], ...near, talk(6000)]);
  assert.deepEqual(view.asks[0].from, {id: 'npc1', title: 'Жмот', icon: '🧔'});
});

test('{from: null} keeps the question neutral even from a character’s button', () => {
  const {view} = run(quest(), [[0, {type: 'start'}], ...near, talk(6000, 'npc2')]);
  assert.equal(view.asks[0].from, null);
});

test('{from: "npc1"} names the character outside its button (a zone event)', () => {
  const {view} = run(quest(), [[0, {type: 'start'}], ...[0, 1, 2, 3].map(i => [1000 + i * 1000, {type: 'gps', lat: 50.0201, lon: 10.0, accuracy: 3}])]);
  assert.equal(view.asks[0].from.id, 'npc1');
});

test('a question outside any button has no speaker', () => {
  const {view} = run(quest('onStart(function () { ask("q", "Готов?", ["Да"]); });'), [[0, {type: 'start'}]]);
  assert.equal(view.asks[0].from, null);
});

test('an unknown «from» is a script error', () => {
  const {notes} = run(quest('onStart(function () { ask("q", "?", ["Да"], null, {from: "ghost"}); });'), [[0, {type: 'start'}]]);
  assert.ok(notes.some(n => n.type === 'script-error'));
});

test('the fork: «В другой раз» brings «Поговорить» back, «Да сделаю» keeps it off', () => {
  const base = [[0, {type: 'start'}], ...near, talk(6000)];
  const later = run(quest(), [...base, answer(7000, 'deal', 1)]).view;
  assert.equal(later.asks.length, 0);
  assert.ok(later.near.find(n => n.id === 'npc1').commands.some(c => c.id === 'talk'));
  const yes = run(quest(), [...base, answer(7000, 'deal', 0)]).view;
  assert.equal(yes.near.find(n => n.id === 'npc1').commands.some(c => c.id === 'talk'), false);
});

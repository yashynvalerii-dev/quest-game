// Ink dialogues of characters (owner 2026-12-06: «Да, Ink — берём проверенные решения»).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {compileDialog} from '../public/engine/dialog.js';
import {validateQuest} from '../public/quest/format.js';
import {logicFindings} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';

const at = (lat, lon) => ({kind: 'circle', lat, lon, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15});
const DIALOG = `Торговец: {Чего надо?|Снова ты?}
* [Купить аптечку] Держи.
  ~ give("kit")
* {has("key")} [Показать ключ] Откуда он у тебя?!
  ~ add("coins", 5)
+ [Уйти]`;
const quest = (code = '') => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-d', title: 'd', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'coins', kind: 'number', initial: 0}, {id: 'talked', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], zones: [],
  items: [{id: 'kit-class', title: 'Аптечка', props: {}}, {id: 'kit', of: 'kit-class'}, {id: 'key-class', title: 'Ключ', props: {}}, {id: 'key', of: 'key-class', start: {where: 'player'}}],
  characters: [{id: 'trader', title: 'Торговец', icon: '🧙', place: at(50, 10), dialog: DIALOG}],
  script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events) {
  let st = newGame(q, 'p'); let t = T; const notes = [];
  st = apply(q, st, {type: 'start', at: t}).state;
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));

test('a character with a dialogue has «Поговорить» near; the talk shows lines and answers, acts through the game API', () => {
  const q = quest('onDialogEnd("trader", function () { add("talked", 1); });');
  let {st, view} = play(q, near);
  assert.ok(view.near[0].commands.some(c => c.id === 'talk'));
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}]));
  assert.deepEqual(view.talk.lines, ['Торговец: Чего надо?']);
  assert.deepEqual(view.talk.choices, ['Купить аптечку', 'Показать ключ', 'Уйти']);
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}, {type: 'talk-choice', option: 1}]));
  assert.equal(st.vars.coins, 5);
  assert.equal(view.talk.ended, true);
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}, {type: 'talk-choice', option: 0}, {type: 'talk-close'},
    {type: 'command', obj: 'trader', command: 'talk'}]));
  assert.equal(st.items.kit.at, 'player'); // give("kit") from Ink
  assert.equal(st.vars.talked, 1); // onDialogEnd
  assert.deepEqual(view.talk.lines, ['Торговец: Снова ты?']); // Ink remembers
  assert.deepEqual(view.talk.choices, ['Показать ключ', 'Уйти']); // «*» answers once
  assert.ok(st.diary.some(d => d.kind === 'talk' && d.me && d.text === 'Купить аптечку'));
});

test('far away there is no talk; the block «начать диалог» opens it anyway; the robot can talk', () => {
  const q = quest('onStart(function () { talk("trader"); });');
  const {view} = play(q, []);
  assert.ok(view.talk);
  const far = play(quest(), [{type: 'command', obj: 'trader', command: 'talk'}]);
  assert.ok(!far.view.talk);
  const r = explore(quest(), {maxStates: 400});
  assert.ok(r.states > 3);
});

test('Ink errors are found with the scenarist\'s line numbers; the format and the analyzer check dialogues', () => {
  assert.deepEqual(compileDialog(DIALOG).errors, []);
  const bad = compileDialog('Привет\n* [Туда] -> nowhere');
  assert.match(bad.errors[0], /line 2/);
  const q = quest();
  q.characters[0].dialog = 'Привет\n* [Туда] -> nowhere';
  assert.ok(validateQuest(q).issues.some(i => i.code === 'character.dialog'));
  const plain = {...quest(), characters: [{id: 'g', title: 'Стража', place: at(50, 10)}]};
  assert.ok(logicFindings(plain, 'onStart(function () { talk("g"); });').some(f => f.code === 'an.no-dialog'));
});

test('the player\'s name and team: typed at the entrance, in the blocks and in Ink; the lab can rename / move a player', () => {
  const q = quest('onStart(function () { set("coins", playerTeam() === "B" ? 1 : 2); });');
  q.characters[0].dialog = '{Привет, {playerName()}!|Снова ты, {playerName()}?}\n+ [Уйти]';
  let st = newGame(q, 'uid-1', {name: 'Валера', team: 'B'});
  st = apply(q, st, {type: 'start', at: T}).state;
  assert.equal(st.vars.coins, 1);
  for (const [i, ev] of [...near, {type: 'command', obj: 'trader', command: 'talk'}].entries()) st = apply(q, st, {...ev, at: T + 1000 * (i + 1)}).state;
  assert.deepEqual(viewOf(q, st).talk.lines, ['Привет, Валера!']);
  st = apply(q, st, {type: 'profile', name: 'Игрок 2', at: T + 9000}).state;
  assert.deepEqual(st.me, {name: 'Игрок 2', team: 'B'});
  assert.equal(newGame(q, 'p7').me, undefined); // no profile — the id stands for the name
});

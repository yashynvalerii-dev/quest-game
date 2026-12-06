// K4: characters (Wherigo Character) and commands (Wherigo Commands), «с чем», the built-in «Взять».
import test from 'node:test';
import {asThings} from './things.mjs';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {logicFindings} from '../public/editor/analyze.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const at = (lat, lon, r = 20) => ({kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 10, exitBufferPct: 15});
const quest = (code, extra = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-c', title: 'c', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'coins', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Дверь', text: 'Открой', revision: 1, place: at(50.002, 10), checks: {need: 'all', list: [{kind: 'code', value: 'никогда'}]}, show: {mode: 'map-point'}},
    {id: 'end', type: 'finish', text: 'Конец'}],
  edges: [{from: 't1', to: 'end'}],
  items: asThings([{id: 'key', title: 'Ключ', icon: '🗝️', props: {}, start: {where: 'step', step: 't1'}},
    {id: 'shell', title: 'Ракушка', icon: '🐚', props: {price: 60}, start: {where: 'player'},
      commands: [{id: 'look', title: 'Осмотреть'}, {id: 'give', title: 'Отдать', with: 'near'}]}]),
  characters: [{id: 'trader', title: 'Торговец', icon: '🧙', text: 'Скупает ракушки', place: at(50, 10),
    commands: [{id: 'talk', title: 'Поговорить'}, {id: 'secret', title: 'Тайна', on: false}]}],
  script: {code}, ...extra,
});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  let t = T;
  for (const ev of steps) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const near = (lat, lon) => [1, 2, 3, 4].map(() => ({type: 'gps', lat, lon, accuracy: 3}));

test('a character: buttons only near, events, «с чем», disabled commands, show / hide / moveTo', () => {
  const q = quest(`onCommand("trader", "talk", function () { add("coins", 1); enableCommand("trader", "secret"); });
onCommand("trader", "secret", function () { add("coins", 100); hide("trader"); });
onCommand("shell", "give", function (target) { if (target == "trader") { take("shell"); add("coins", 60); } });
onCommand("shell", "look", function () { say("Красивая"); });`);
  assert.ok(play(q, [{type: 'start'}, {type: 'command', obj: 'trader', command: 'talk'}]).notes.some(n => n.reason === 'not-near'));
  let r = play(q, [{type: 'start'}, ...near(50, 10)]);
  assert.deepEqual(r.view.near.map(o => [o.id, o.commands.map(c => c.id)]), [['trader', ['talk']]]);
  assert.deepEqual(r.view.bag[0].commands.find(c => c.id === 'give').targets.map(x => x.id), ['trader']);
  r = play(q, [{type: 'start'}, ...near(50, 10), {type: 'command', obj: 'trader', command: 'secret'}]);
  assert.ok(r.notes.some(n => n.reason === 'no-such-command')); // switched off until «talk»
  r = play(q, [{type: 'start'}, ...near(50, 10), {type: 'command', obj: 'trader', command: 'talk'}, {type: 'command', obj: 'trader', command: 'secret'}]);
  assert.equal(r.st.vars.coins, 101);
  assert.deepEqual(r.view.near, []); // hidden
  r = play(q, [{type: 'start'}, ...near(50, 10), {type: 'command', obj: 'shell', command: 'give', with: 'trader'}]);
  assert.equal(r.st.vars.coins, 60);
  assert.deepEqual(r.view.bag, []);
  assert.ok(r.st.diary.some(d => d.kind === 'command' && d.text === 'Отдать: Ракушка → Торговец'));
  r = play(q, [{type: 'start'}, {type: 'command', obj: 'shell', command: 'give', with: 'trader'}]); // far away
  assert.ok(r.notes.some(n => n.reason === 'no-such-target'));
  r = play(q, [{type: 'start'}, {type: 'command', obj: 'shell', command: 'look'}]); // an item's button works anywhere
  assert.ok(r.st.diary.some(d => d.text === 'Красивая'));
  const q2 = quest('onStart(function () { moveTo("trader", "t1"); });');
  r = play(q2, [{type: 'start'}, ...near(50.002, 10)]);
  assert.deepEqual(r.view.near.map(o => o.id).sort(), ['key', 'trader']);
});

test('«Взять»: an item at a place of a step, when near; the scenario can switch it off', () => {
  const q = quest('onCommand("key", "take", function () { say("Взял ключ"); });');
  let r = play(q, [{type: 'start'}, {type: 'command', obj: 'key', command: 'take'}]);
  assert.ok(r.notes.some(n => n.reason === 'not-near'));
  r = play(q, [{type: 'start'}, ...near(50.002, 10)]);
  assert.deepEqual(r.view.near.find(o => o.id === 'key').commands.map(c => c.id), ['take']);
  r = play(q, [{type: 'start'}, ...near(50.002, 10), {type: 'command', obj: 'key', command: 'take'}]);
  assert.ok(r.view.bag.some(i => i.id === 'key'));
  assert.ok(r.st.diary.some(d => d.text === 'Взял ключ'));
  const off = quest('onStart(function () { disableCommand("key", "take"); });');
  r = play(off, [{type: 'start'}, ...near(50.002, 10), {type: 'command', obj: 'key', command: 'take'}]);
  assert.ok(!r.view.bag.some(i => i.id === 'key'));
  const never = quest('', {items: asThings([{id: 'key', title: 'Ключ', props: {}, start: {where: 'step', step: 't1'}, take: false}])});
  assert.deepEqual(play(never, [{type: 'start'}, ...near(50.002, 10)]).view.near.find(o => o.id === 'key').commands, []);
});

test('the robot walks to characters and presses their buttons', () => {
  const q = quest('onCommand("trader", "talk", function () { open("end"); });');
  const run = explore(q);
  assert.deepEqual(run.scriptErrors, []);
  assert.deepEqual(run.finishes.never, []);
});

test('the format and the build know characters and commands', () => {
  const issues = q => validateQuest(q).issues.filter(i => /^(character|command|quest\.characters)/.test(i.code)).map(i => i.code);
  assert.deepEqual(issues(quest('')), []);
  assert.deepEqual(issues(quest('', {characters: [{id: 'key', title: 'x', place: at(1, 1)}]})), ['character.id']); // like an item
  assert.deepEqual(issues(quest('', {characters: [{id: 'g', title: 'x', place: at(1, 1), commands: [{id: 'take', title: 'x'}]}]})), ['command.bad']);
  const q = quest('');
  const codes = c => logicFindings(q, c).map(f => f.code);
  assert.ok(codes('onCommand("nobody", "talk", function () {});').includes('an.no-object'));
  assert.ok(codes('onCommand("trader", "dance", function () {});').includes('an.no-command'));
  assert.ok(codes('onStart(function () { show("ghost"); });').includes('an.no-character'));
  assert.ok(codes('').includes('an.command-no-handler'));
  assert.ok(!codes('onCommand("trader", function () {}); onCommand("shell", function () {});').includes('an.command-no-handler'));
});

// «Вопрос игроку с вариантами» (Wherigo Input / MultipleChoice): ask(name, text, options, values?), onAnswer(name, f).
import test from 'node:test';
import {asThings} from './things.mjs';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {logicFindings} from '../public/editor/analyze.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({
  format: 'quest-game', formatVersion: 2, id: 'q-ask', title: 'ask', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'gold', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Торговец', text: 'Подойди', checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  items: asThings([{id: 'shell', title: 'Ракушка', icon: '🐚', props: {price: 60}, start: {where: 'player'}},
    {id: 'stone', title: 'Камень', icon: '🪨', props: {price: 10}, start: {where: 'player'}}]),
  script: {code},
});

// The trader of the scenario department's test (30.11): a menu, selling from the backpack, back to the menu.
const TRADER = `
function menu() { ask("menu", "Привет! Что будем делать?", ["Продать", "Уйти"]); }
onStart(function () { menu(); });
onAnswer("menu", function (a) {
  if (a == "Продать") {
    var bag = backpack(), labels = [];
    for (var i = 0; i < bag.length; i++) labels.push(itemTitle(bag[i]) + " — " + prop(bag[i], "price"));
    labels.push("Назад");
    bag.push("");
    ask("sell", "Что продать?", labels, bag);
  }
});
onAnswer("sell", function (item) {
  if (item != "") { add("gold", prop(item, "price")); take(item); say("Продано: " + itemTitle(item)); }
  menu();
});`;

function play(q, events) {
  let st = newGame(q, 'p');
  let t = T;
  const notes = [];
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}

test('a menu, a list built from the backpack, values instead of labels, back to the menu', () => {
  const q = quest(TRADER);
  let r = play(q, [{type: 'start'}]);
  assert.deepEqual(r.view.asks, [{id: 'menu', text: 'Привет! Что будем делать?', options: ['Продать', 'Уйти'], from: null, emphasis: 'normal'}]);
  r = play(q, [{type: 'start'}, {type: 'answer', ask: 'menu', option: 0}]);
  assert.deepEqual(r.view.asks.map(a => a.id), ['sell']);
  assert.deepEqual(r.view.asks[0].options, ['Ракушка — 60', 'Камень — 10', 'Назад']);
  r = play(q, [{type: 'start'}, {type: 'answer', ask: 'menu', option: 0}, {type: 'answer', ask: 'sell', option: 0}]);
  assert.equal(r.st.vars.gold, 60);
  assert.deepEqual(r.view.bag.map(i => i.id), ['stone']);
  assert.deepEqual(r.view.asks.map(a => a.id), ['menu']); // back in the menu
  assert.ok(r.st.diary.some(d => d.kind === 'answer' && d.text === 'Ракушка — 60'));
  assert.ok(r.st.diary.some(d => d.kind === 'message' && d.text === 'Продано: Ракушка'));
  // «Уйти» closes the dialogue without touching the task
  r = play(q, [{type: 'start'}, {type: 'answer', ask: 'menu', option: 1}]);
  assert.deepEqual(r.view.asks, []);
  assert.ok(r.st.active.t1);
});

test('a wrong or repeated answer is refused; a finished game asks nothing', () => {
  const q = quest(TRADER);
  let r = play(q, [{type: 'start'}, {type: 'answer', ask: 'menu', option: 5}]);
  assert.ok(r.notes.some(n => n.type === 'refused' && n.reason === 'no-such-answer'));
  r = play(q, [{type: 'start'}, {type: 'answer', ask: 'nope', option: 0}]);
  assert.ok(r.notes.some(n => n.type === 'refused' && n.reason === 'no-such-answer'));
  r = play(q, [{type: 'start'}, {type: 'submit', node: 't1', kind: 'code', value: '1'}]);
  assert.ok(r.st.finished);
  assert.deepEqual(r.view.asks, []);
});

test('bad questions are script errors', () => {
  for (const code of ['onStart(function () { ask("", "?", ["a"]); });', 'onStart(function () { ask("m", "?", []); });',
    'onStart(function () { ask("m", "?", ["a", "b"], ["x"]); });']) {
    const r = play(quest(code), [{type: 'start'}]);
    assert.ok(r.notes.some(n => n.type === 'script-error'), code);
  }
  const r = play(quest('onStart(function () { ask("m", "?", ["a"]); unask("m"); });'), [{type: 'start'}]);
  assert.deepEqual(r.view.asks, []);
});

test('the robot presses every button and finds the whole tree', () => {
  const run = explore(quest(TRADER));
  assert.deepEqual(run.scriptErrors, []);
  assert.deepEqual(run.finishes.never, []);
  assert.ok(run.states > 5);
});

test('the build warns about questions nobody answers and answers to questions nobody asks', () => {
  const q = quest('');
  const codes = f => logicFindings(q, f).map(x => x.code);
  assert.ok(codes('onStart(function () { ask("m", "?", ["a"]); });').includes('an.ask-no-handler'));
  assert.ok(codes('onAnswer("x", function (a) { say(a); });').includes('an.answer-never-asked'));
  assert.ok(codes('onStart(function () { ask("m", "?", []); }); onAnswer("m", function (a) {});').includes('an.ask-empty'));
  assert.deepEqual(codes(TRADER).filter(c => c.startsWith('an.ask') || c.startsWith('an.answer') || c === 'an.no-step'), []);
});

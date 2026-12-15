// Scenario rule 15.12: a message may carry an insight — the next action, kept apart from the story text.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {recapOf} from '../public/player/goals.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-ins', title: 'ins', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  script: {code},
});
const run = code => apply(quest(code), newGame(quest(code), 'p'), {type: 'start', at: T}).state;

test('the insight is kept apart in the window and the diary, and is the recap', () => {
  const q = quest('onStart(function () { popup("d", "Запись прочитана.", {title: "Пакет", insight: {title: "💡 Озарение", text: "Отнести пакет Учёному"}}); });');
  const st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  const m = viewOf(q, st).popups[0];
  assert.equal(m.text, 'Запись прочитана.');
  assert.deepEqual(m.insight, {title: '💡 Озарение', text: 'Отнести пакет Учёному'});
  const d = st.diary.at(-1);
  assert.equal(d.text, 'Пакет: Запись прочитана.');
  assert.equal(d.insight.text, 'Отнести пакет Учёному');
  assert.equal(recapOf(st.diary), 'Отнести пакет Учёному');
});

test('a plain string is an insight with the default title; old messages stay as they were', () => {
  let st = run('onStart(function () { popup("d", "Текст", {insight: "Иди на север"}); });');
  assert.deepEqual(st.diary.at(-1).insight, {text: 'Иди на север'});
  st = run('onStart(function () { popup("d", "Текст"); });');
  assert.equal(st.diary.at(-1).insight, undefined);
  assert.equal(recapOf(st.diary), 'Текст');
});

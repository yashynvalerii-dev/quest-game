// Scenarist's letter 2026-12-16: zoneTitle() named the zone, but task cards kept «Участок 45».
// {zone:ID} / {var:NAME} in task and activity texts — resolved when shown (Skyrim's quest text aliases).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, storyText} from '../public/engine/game.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-t', title: 'T', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'n', kind: 'number', initial: 3}], participants: [],
  activities: [{id: 'nav', title: 'Куратор · {zone:z45}', start: 't1'}],
  zones: [{id: 'z45', title: 'Участок 45', place: {kind: 'circle', lat: 52, lon: 13, radiusM: 20, playerRadiusM: 15, exitBufferPct: 15}}],
  nodes: [{id: 't1', type: 'task', title: 'Дойти: {zone:z45}', text: 'Ещё {var:n} шага до {zone:z45}. {zone:nope} {other}', revision: 1, activity: 'nav',
    checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}}, {id: 'end', type: 'finish', text: 'ok', activity: 'nav'}],
  edges: [{from: 't1', to: 'end'}], script: {code: 'onStart(function () { zoneTitle("z45", "Стоянка «Перевал-Ветер»"); });'}};

test('task and activity texts take the zone’s story name and variables', () => {
  let st = newGame(q, 'p');
  st = apply(q, st, {type: 'start', at: T}).state;
  const v = viewOf(q, st);
  const card = v.items.find(x => x.id === 't1');
  assert.equal(card.title, 'Дойти: Стоянка «Перевал-Ветер»');
  assert.equal(card.text, 'Ещё 3 шага до Стоянка «Перевал-Ветер». {zone:nope} {other}', 'unknown tokens stay as written');
  assert.equal(v.activities[0].title, 'Куратор · Стоянка «Перевал-Ветер»');
});

test('plain texts are untouched', () => {
  assert.equal(storyText(q, {}, 'Найти тайник'), 'Найти тайник');
  assert.equal(storyText(q, {}, undefined), '');
});

// Scenarist's letter 2026-12-17: «Возьми приёмник в руку» stayed on the card with the receiver already in hand
test('setTaskText changes the instruction of the open task for this opening only', () => {
  const q2 = {...q, script: {code: 'var n = 0; onStart(function () { setTaskText("t1", "Ориентируйся по сигналу: {zone:z45}"); }); onCommand("z45", "x", function () { setTaskText("t1", ""); });'}};
  let st = newGame(q2, 'p');
  st = apply(q2, st, {type: 'start', at: T}).state;
  let card = viewOf(q2, st).items.find(x => x.id === 't1');
  assert.equal(card.text, 'Ориентируйся по сигналу: Участок 45');
  assert.equal(viewOf(q2, st).activities[0].tasks[0].text, 'Ориентируйся по сигналу: Участок 45', '«Поручения» reads the same line');
  // a new opening of the task shows the author's text again
  st.active.t1.since += 1;
  card = viewOf(q2, st).items.find(x => x.id === 't1');
  assert.match(card.text, /^Ещё 3 шага/);
});

test('setTaskText on a closed task is a script error', () => {
  const q3 = {...q, script: {code: 'onStart(function () { setTaskText("end", "x"); });'}};
  const r = apply(q3, newGame(q3, 'p'), {type: 'start', at: T});
  assert.ok(r.notes.some(n => n.type === 'script-error' && /not active/.test(n.message)));
});

test('setStepResult marks the checklist line and leaves the technical state alone', () => {
  const q4 = {...q, script: {code: 'onStart(function () { setStepResult("t1", "❌", "пусто"); });'}};
  let st = apply(q4, newGame(q4, 'p'), {type: 'start', at: T}).state;
  const step = viewOf(q4, st).activities[0].tasks[0];
  assert.deepEqual(step.result, {icon: '❌', text: 'пусто'});
  assert.equal(step.done, null);
  const q5 = {...q, script: {code: 'onStart(function () { setStepResult("t1", "❌", "пусто"); setStepResult("t1", "", ""); });'}};
  st = apply(q5, newGame(q5, 'p'), {type: 'start', at: T}).state;
  assert.equal(viewOf(q5, st).activities[0].tasks[0].result, null);
});

test('reports name tasks with story names, not raw tokens', async () => {
  const {nameOf} = await import('../public/lab/notes.js');
  let st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  assert.equal(nameOf(q, 't1', st), 'Дойти: Стоянка «Перевал-Ветер»');
});

test('the navigation bar names the zone by its story name', () => {
  const q6 = {...q, script: {code: 'onStart(function () { zoneTitle("z45", "Тайник «Ржавый»"); navigate("z45", "arrow", "exact"); });'}};
  const st = apply(q6, newGame(q6, 'p'), {type: 'start', at: T}).state;
  assert.equal(viewOf(q6, st).nav.title, 'Тайник «Ржавый»');
});

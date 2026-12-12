// D-057: the goal tracker — focus (pinned, main, nearest), rows (main first, then nearest known), at most three,
// distances only for shown places, the activity checklist, the recap, the «focus» event.
import test from 'node:test';
import assert from 'node:assert/strict';
import {goalsOf, stepsOf, knownDistance, recapOf} from '../public/player/goals.js';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';

const task = (id, o = {}) => ({id, kind: 'task', title: id, show: 'text', distance: null, since: 0, main: false, ...o});

test('one goal: it is the focus, no rows', () => {
  const g = goalsOf({items: [task('a')]});
  assert.equal(g.focus.id, 'a'); assert.deepEqual(g.rows, []); assert.equal(g.more, 0);
});

test('main first, then the nearest shown place, then the oldest; a hidden place never counts by distance', () => {
  const items = [task('far', {show: 'map-point', distance: 900}), task('hidden', {show: 'text', distance: 10, since: 1}),
    task('near', {show: 'distance', distance: 120}), task('main', {main: true, since: 5})];
  const g = goalsOf({items});
  assert.equal(g.focus.id, 'main');
  assert.deepEqual(g.rows.map(x => x.id), ['near', 'far', 'hidden']);
  assert.equal(knownDistance(items[1]), null);
});

test('the pinned goal is the focus while open; more than three rows → «ещё N»', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id, i) => task(id, {since: i}));
  const g = goalsOf({items, focusPref: 'c'});
  assert.equal(g.focus.id, 'c'); assert.deepEqual(g.rows.map(x => x.id), ['a', 'b', 'd']); assert.equal(g.more, 1);
  assert.equal(goalsOf({items, focusPref: 'gone'}).focus.id, 'a');
});

test('the checklist of the focus goal’s activity: only with two or more known steps', () => {
  const view = {activities: [{id: 'act', title: 'Лаборатория', tasks: [{id: 'a', title: 'Жмот', open: false, done: 'ok'}, {id: 'b', title: 'Учёный', open: true, done: null}]}]};
  const s = stepsOf(view, {id: 'b', activity: 'act'});
  assert.equal(s.title, 'Лаборатория'); assert.deepEqual(s.steps.map(x => [x.id, x.done, x.focus]), [['a', 'ok', false], ['b', null, true]]);
  assert.equal(stepsOf({activities: [{id: 'act', tasks: [{id: 'b'}]}]}, {id: 'b', activity: 'act'}), null);
});

test('the recap: the last story line of the diary', () => {
  assert.equal(recapOf([{kind: 'message', text: 'Старое'}, {kind: 'points', text: ''}, {kind: 'message', text: 'Жмот отметил место'}, {kind: 'command', text: 'Поговорить: Жмот'}]), 'Жмот отметил место');
  assert.equal(recapOf([]), '');
});

const quest = {
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-g', title: 'g', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 'p1',
  activities: [{id: 'side', title: 'Побочное', start: 'p1'}, {id: 'story', title: 'Сюжет', start: 't3', main: true}],
  nodes: [{id: 'p1', type: 'parallel', title: 'Два дела', tasks: ['t1', 't2'], need: 'all', activity: 'side'},
    {id: 't1', type: 'task', title: 'Первое', text: '1', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}, activity: 'side'},
    {id: 't2', type: 'task', title: 'Второе', text: '2', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '2'}]}, show: {mode: 'text'}, activity: 'side'},
    {id: 't3', type: 'task', title: 'Главное', text: '3', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '3'}]}, show: {mode: 'text'}, activity: 'story'},
    {id: 'e1', type: 'finish', text: 'Конец', activity: 'side'}, {id: 'e2', type: 'finish', text: 'Конец', activity: 'story'}],
  edges: [{from: 'p1', to: 'e1'}, {from: 't3', to: 'e2'}],
  script: {code: ''},
};

test('the engine: tasks carry their activity and «main»; «focus» pins only an open task', () => {
  let st = newGame(quest, 'p');
  st = apply(quest, st, {type: 'start', at: 1}).state;
  let v = viewOf(quest, st);
  const open = v.items.filter(i => i.kind === 'task').map(i => i.id).sort();
  assert.deepEqual(open, ['t1', 't2', 't3']);
  assert.equal(v.items.find(i => i.id === 't3').main, true);
  assert.equal(goalsOf(v).focus.id, 't3');
  const r = apply(quest, st, {type: 'focus', node: 't2', at: 2});
  assert.equal(goalsOf(viewOf(quest, r.state)).focus.id, 't2');
  const bad = apply(quest, r.state, {type: 'focus', node: 'e1', at: 3});
  assert.ok(bad.notes.some(n => n.type === 'refused'));
});

test('the format accepts «main» on an activity only as yes/no', () => {
  assert.equal(validateQuest(quest).ok, true);
  assert.equal(validateQuest({...quest, activities: [{...quest.activities[0], main: 'yes'}, quest.activities[1]]}).ok, false);
});

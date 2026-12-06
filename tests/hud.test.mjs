// «Панель игрока» (Free Play stage 4, owner «Согласен» 2026-12-05 23:58): indicators set up by the scenarist.
import test from 'node:test';
import {asThings} from './things.mjs';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {hudShown, hudView} from '../public/engine/hud.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = (hud, extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-h', title: 'Мир', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, participants: [], nodes: [], edges: [],
  vars: [{id: 'health', kind: 'number', initial: 100}, {id: 'name', kind: 'text', initial: 'Сталкер'}, {id: 'key', kind: 'bool', initial: false}],
  items: asThings([{id: 'kit', title: 'Аптечка', start: {where: 'player'}}, {id: 'lamp', title: 'Фонарь', start: {where: 'player'}, props: {charge: 80}}]),
  activities: [{id: 'race', title: 'Гонка', launch: 'block'}], hud, ...extra});

test('indicators read the game: variables, items, properties; bars and low thresholds; hidden ones are not drawn', () => {
  const q = quest([
    {id: 'hp', title: 'Здоровье', icon: '❤️', source: {kind: 'var', ref: 'health'}, show: 'bar', max: 100, low: 30, color: '#e03131'},
    {id: 'nm', title: 'Имя', source: {kind: 'var', ref: 'name'}, show: 'text'},
    {id: 'k', title: 'Ключ', source: {kind: 'var', ref: 'key'}, show: 'bool'},
    {id: 'bag', title: 'Вещей', source: {kind: 'items'}},
    {id: 'ch', title: 'Заряд', source: {kind: 'prop', ref: 'lamp', prop: 'charge'}, show: 'bar', max: 100},
    {id: 'rad', title: 'Радиация', source: {kind: 'var', ref: 'health'}, visible: false},
  ], {script: {code: 'onStart(function () { set("health", 20); spawn("kit-class", "player"); });'}});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  const st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  const hud = viewOf(q, st).hud;
  assert.deepEqual(hud.map(x => x.id), ['hp', 'nm', 'k', 'bag', 'ch']);
  assert.deepEqual(hudShown(hud[0], T), {text: '20 / 100', ratio: 0.2, low: true});
  assert.deepEqual(hud.slice(1).map(x => hudShown(x, T).text), ['Сталкер', '✗', '3', '80 / 100']);
});

test('clocks tick on the screen: activity time and a timer counting down', () => {
  const q = quest([{id: 't', title: 'Гонка', source: {kind: 'actTime', ref: 'race'}}, {id: 'b', title: 'Бомба', source: {kind: 'timer', ref: 'boom'}, show: 'bar', max: 60}],
    {script: {code: 'onStart(function () { startActivity("race"); timer("boom", 60); });'}});
  const st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  const [time, bomb] = viewOf(q, st).hud;
  assert.equal(hudShown(time, T + 75000).text, '1:15');
  assert.deepEqual(hudShown(bomb, T + 15000), {text: '0:45 / 1:00', ratio: 0.75, low: false});
});

test('validation: unknown variable, activity, item; a bar needs a maximum; a colour is #RRGGBB', () => {
  const codes = hud => validateQuest(quest(hud)).issues.filter(i => i.level === 'error').map(i => i.code);
  assert.deepEqual(codes([{id: 'a', title: 'x', source: {kind: 'var', ref: 'nope'}}]), ['hud.ref']);
  assert.deepEqual(codes([{id: 'a', title: 'x', source: {kind: 'actPoints', ref: 'nope'}}]), ['hud.ref']);
  assert.deepEqual(codes([{id: 'a', title: 'x', source: {kind: 'prop', ref: 'lamp'}}]), ['hud.ref']);
  assert.deepEqual(codes([{id: 'a', title: 'x', source: {kind: 'var', ref: 'health'}, show: 'bar'}]), ['hud.max']);
  assert.deepEqual(codes([{id: 'a', title: 'x', source: {kind: 'var', ref: 'health'}, color: 'red'}]), ['hud.color']);
  assert.deepEqual(codes([{id: 'a', title: '', source: {kind: 'what'}}]), ['hud.title', 'hud.source']);
  assert.deepEqual(hudView({hud: []}, {}), []);
});

test('blocks show, hide, colour and resize indicators; unknown names are caught', async () => {
  const {buildReport} = await import('../public/editor/analyze.js');
  const q = quest([{id: 'rad', title: 'Радиация', source: {kind: 'var', ref: 'health'}, show: 'bar', max: 100, visible: false}],
    {script: {code: 'onStart(function () { showIndicator("rad"); indicatorColor("rad", "#7048e8"); indicatorMax("rad", 200); });'}});
  let st = newGame(q, 'p');
  assert.deepEqual(viewOf(q, st).hud, []);
  st = apply(q, st, {type: 'start', at: T}).state;
  const [rad] = viewOf(q, st).hud;
  assert.deepEqual([rad.color, rad.max, hudShown(rad, T).ratio], ['#7048e8', 200, 0.5]);
  const bad = quest([], {script: {code: 'onStart(function () { hideIndicator("ghost"); });'}});
  assert.ok(buildReport(bad, bad.script.code).findings.some(f => f.code === 'an.no-indicator'));
  const r = apply(bad, newGame(bad, 'p'), {type: 'start', at: T});
  assert.ok(r.notes.some(n => n.type === 'script-error' && /ghost/.test(n.message)));
});

// «Скопировать для сценариста» (owner 2026-12-06): the blocks as text instead of a screenshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotText, blockLines} from '../public/editor/snapshot.js';

// a tiny stand-in for Blockly blocks: fields, a value input and a statement input
const B = {NEXT_STATEMENT: 4, INPUT_VALUE: 1};
const field = text => ({getText: () => text});
function block(words, {value = null, body = null, next = null, enabled = true} = {}) {
  return {
    inputList: [
      {fieldRow: words.map(field), connection: value ? {type: B.INPUT_VALUE, targetBlock: () => value} : null},
      ...(body ? [{fieldRow: [field('делать')], connection: {type: B.NEXT_STATEMENT, targetBlock: () => body}}] : []),
    ],
    getNextBlock: () => next, isEnabled: () => enabled, isCollapsed: () => false, toString: () => words.join(' '),
  };
}

test('block stacks read like the screen: words, values inline, statements indented, disabled marked', () => {
  const say = block(['сообщение на экране'], {value: block(['«Привет»']), next: block(['начать активность', 'Гонка'], {enabled: false})});
  const ev = block(['когда игрок вошёл в зону', 'Ворота'], {body: say});
  assert.deepEqual(blockLines(B, ev), [
    'когда игрок вошёл в зону Ворота делать',
    '  сообщение на экране [«Привет»]',
    '  начать активность Гонка (отключён)',
  ]);
});

test('the text: objects with ids, numbered stacks with loose ones flagged, the code and the checks', () => {
  const quest = {id: 'q-k', title: 'Торговец', zones: [{id: 'gate', title: 'Ворота'}],
    characters: [{id: 'npc1', title: 'Торговец', commands: [{id: 'trade', title: 'Торговать'}]}],
    items: [{id: 'kit-class', title: 'Аптечка', props: {charge: 3}}, {id: 'kit', of: 'kit-class', start: {where: 'step', step: 'gate'}}], activities: [{id: 'a1', title: 'Гонка', launch: 'block'}],
    nodes: [], vars: [{id: 'money', kind: 'number', initial: 100}], hud: []};
  const text = snapshotText({quest, build: 'v0.45.0 b0057', now: new Date(Date.UTC(2026, 11, 6, 12, 0)), code: 'onStart(function () {});',
    stacks: [{lines: ['когда игра началась'], x: 20, y: 30, loose: false}, {lines: ['добавить баллы 5'], x: 400, y: 30, loose: true}],
    findings: [{level: 'warning', text: 'Блок вне события'}]});
  for (const part of ['«Торговец» (q-k)', '◎ Ворота (gate)', '🧑 Торговец (npc1) [кнопки: trade «Торговать»]', '📦 Аптечка (kit-class) {"charge":3}', 'kit — kit-class (в gate)',
    '🏁 Гонка (a1) — кубиком', 'money (number = 100)', '2 группы', '1. (x 20, y 30)', '2. (x 400, y 30) ⚠ НЕ подключено к событию',
    '   добавить баллы 5', '```js\nonStart(function () {});\n```', '- ⚠️ Блок вне события', '2026-12-06 12:00 UTC']) assert.ok(text.includes(part), part);
});

test('the whole quest for the scenarist: forms, margins, coordinates, nearest neighbours; works without the blocks open', async () => {
  const {snapshotText, placeText} = await import('../public/editor/snapshot.js');
  const circle = {kind: 'circle', lat: 51.01, lon: 11.0, radiusM: 12, playerRadiusM: 10, exitBufferPct: 15};
  const drawn = {kind: 'object', lat: 51.011, lon: 11.001, playerRadiusM: 5, exitBufferPct: 15, shape: {type: 'area', rings: [[[51.011, 11.001], [51.0112, 11.001], [51.0112, 11.0013], [51.011, 11.001]]]}};
  assert.match(placeText(circle), /круг 12 м, центр 51\.010000, 11\.000000; запас GPS 10 м, выход \+15 %/);
  assert.match(placeText(drawn), /нарисованная форма, площадь, 4 точек.*углы: 51\.011, 11\.001/);
  const quest = {id: 'q', title: 'Мир', zones: [{id: 'z1', title: 'Склад', place: circle}], characters: [{id: 'm', title: 'Жмот', place: drawn}],
    items: [{id: 'c', title: 'Ящик', props: {}}, {id: 'c1', of: 'c', start: {where: 'step', step: 'z1'}}], nodes: [], vars: [], hud: [], settings: {labStart: {lat: 51, lon: 11}}};
  const text = snapshotText({quest, stacks: null, code: '', world: true, build: 'b', now: new Date(0)});
  for (const part of ['## Мир на местности', 'z1 — зона «Склад»: круг 12 м', 'm — персонаж «Жмот»: нарисованная форма', 'c1 (c) лежит в z1',
    'Ближайшие соседи', 'z1: m ', '🚩 старт игрока в лаборатории: 51.000000, 11.000000', 'блоки не открыты']) assert.ok(text.includes(part), part);
});

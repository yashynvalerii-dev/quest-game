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
  for (const part of ['«Торговец» (q-k)', 'gate «Ворота»', 'npc1 «Торговец» [кнопки: trade «Торговать»]', 'kit-class «Аптечка» {"charge":3}', 'kit — kit-class (в gate)',
    'a1 «Гонка» (кубиком)', 'money (number = 100)', '2 группы', '1. (x 20, y 30)', '2. (x 400, y 30) ⚠ НЕ подключено к событию',
    '   добавить баллы 5', '```js\nonStart(function () {});\n```', '- ⚠️ Блок вне события', '2026-12-06 12:00 UTC']) assert.ok(text.includes(part), part);
});

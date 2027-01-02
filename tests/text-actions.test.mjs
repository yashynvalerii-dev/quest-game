// owner 2027-01-02: «{hand:ID|words}» in a task text — a button in the sentence that takes the thing in hand
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {plainText} from '../public/player/screen.js';
import {storyText} from '../public/engine/game.js';

test('outside the live goal the action is its words only; other tokens and braces stay', () => {
  assert.equal(plainText('Источник рядом. {hand:dF|Возьми детектор в руку} и иди на сигнал.'), 'Источник рядом. Возьми детектор в руку и иди на сигнал.');
  assert.equal(plainText('{hand:fz-receiver-1|Приёмник в руку}, {hand:kit#3|набор}'), 'Приёмник в руку, набор');
  assert.equal(plainText('{zone:cache} и {hand:bad id|x}'), '{zone:cache} и {hand:bad id|x}');
});
test('the engine keeps the token for the screen: {zone:} and {var:} resolve, {hand:} passes through', () => {
  const q = {zones: [{id: 'z', title: 'Сейф'}]}, st = {vars: {n: 3}, zones: {}};
  assert.equal(storyText(q, st, '{zone:z}: {hand:dF|в руку}, {var:n}'), 'Сейф: {hand:dF|в руку}, 3');
});
test('the screen draws it live only in the goal and the quest log; a button, «✓ … в руке», or dashed when missing', () => {
  const s = readFileSync(new URL('../public/player/screen.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.equal((s.match(/\{actions: true\}/g) || []).length, 2);
  assert.match(s, /live\?\.act\(\{type: 'hand', item: id\}\)/);
  for (const c of ['.ph-textact {', '.ph-textact.is-done', '.ph-textact.is-off']) assert.ok(css.includes(c), c);
});

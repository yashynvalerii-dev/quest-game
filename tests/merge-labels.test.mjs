// D-093 + scenarist's letter 2026-12-16: one place, one label — the same text once, different texts in lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeLabels} from '../public/map/text.js';

const at = [52, 13], near = [52.00001, 13.00001], far = [52.001, 13];
test('labels of one place merge', () => {
  const out = mergeLabels([
    {kind: 'label', text: 'Куратор', icon: '🧭', at},
    {kind: 'label', text: 'Стоянка куратора «Перевал-Ветер»', at: near},
    {kind: 'label', text: 'Куратор', at},
    {kind: 'label', text: 'Тайник «Кварц-Север»', at: far},
    {kind: 'label', text: 'Кварц-Север', at: far},
    {kind: 'game', text: 'Дорога', at},
  ]);
  const labels = out.filter(l => l.kind === 'label');
  assert.equal(labels.length, 2);
  assert.equal(labels[0].text, 'Куратор\nСтоянка куратора «Перевал-Ветер»');
  assert.equal(labels[0].icon, '🧭');
  assert.equal(labels[1].text, 'Тайник «Кварц-Север»', 'a part of a longer name is not repeated');
  assert.ok(out.some(l => l.kind === 'game'), 'other texts untouched');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {quickAnswers, waitingQuestions} from '../public/player/invites.js';

const view = asks => ({asks, items: []});
const unseen = ids => ids.map(i => `ask:${i}`);

test('one short question over the map is answered on the strip (D-112)', () => {
  const v = view([{id: 'ask-stash', text: 'Схрон: обыскать?', options: ['Обыскать', 'Отмена']}]);
  assert.deepEqual(quickAnswers(waitingQuestions(v, unseen(['ask-stash']))), [{label: 'Обыскать', option: 0}, {label: 'Отмена', option: 1}]);
});
test('several questions, long or many answers keep «Ответить»', () => {
  const two = view([{id: 'a', text: 'x', options: ['Да']}, {id: 'b', text: 'y', options: ['Да']}]);
  assert.equal(quickAnswers(waitingQuestions(two, unseen(['a', 'b']))), null);
  const long = view([{id: 'a', text: 'x', options: ['Взять всё и уйти домой', 'Нет']}]);
  assert.equal(quickAnswers(waitingQuestions(long, unseen(['a']))), null);
  const many = view([{id: 'a', text: 'x', options: ['1', '2', '3', '4']}]);
  assert.equal(quickAnswers(waitingQuestions(many, unseen(['a']))), null);
});
test('a story choice is not a quick answer', () => {
  const v = {asks: [], items: [{kind: 'choice', id: 'c', title: 'Куда?', options: [{id: 'l', title: 'Налево'}]}]};
  assert.equal(quickAnswers(waitingQuestions(v, ['choice:c'])), null);
});
test('a question already seen in «Сейчас» is not on the strip', () => {
  const v = view([{id: 'a', text: 'x', options: ['Да', 'Нет']}]);
  assert.equal(quickAnswers(waitingQuestions(v, [])), null);
});

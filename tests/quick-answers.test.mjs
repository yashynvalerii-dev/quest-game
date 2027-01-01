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

// owner 2027-01-01 («Кордон», the bundle in the cache): the one action where the player stands is on the strip too
import {nearActions} from '../public/player/invites.js';
test('a thing to take or a zone with one button — its button on the strip; characters, grey and several buttons — not', () => {
  const v = {near: [
    {id: 'bundle1', kind: 'item', title: 'Свёрток', icon: '📦', invite: true, commands: [{id: 'take', title: null}]},
    {id: 'crate', kind: 'zone', title: 'Ящик', invite: true, commands: [{id: 'open', title: 'Вскрыть', off: 'нужен набор'}]},
    {id: 'safe', kind: 'zone', title: 'Сейф', invite: true, commands: [{id: 'crack', title: 'Вскрыть сейф'}]},
    {id: 'door', kind: 'zone', title: 'Дверь', invite: true, commands: [{id: 'a', title: 'A'}, {id: 'b', title: 'B'}]},
    {id: 'term', kind: 'zone', title: 'Терминал', invite: true, commands: [{id: 'use', title: 'Применить', with: 'decoder'}]},
    {id: 'quiet', kind: 'zone', title: 'Тихо', invite: false, commands: [{id: 'x', title: 'X'}]},
    {id: 'npc', kind: 'char', title: 'Торговец', invite: true, commands: [{id: 'talk', title: null}]}]};
  assert.deepEqual(nearActions(v).map(a => `${a.obj}>${a.command}`), ['bundle1>take', 'safe>crack']);
  assert.equal(nearActions(v)[0].label, null, 'the engine word «Взять» comes from the locale');
  assert.deepEqual(nearActions({ended: true, near: v.near}), []);
});

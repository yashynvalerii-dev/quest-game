// D-077 (field tests 1–2): a question asked at a place is withdrawn when the player walks away; the scenario hears
// «left» and asks again when he comes back; {near: null} keeps a question open anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, ASK_LEFT} from '../public/engine/game.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 5, playerRadiusM: 10, exitBufferPct: 15};
const quest = code => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-an', title: 'an', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'cache', title: 'Тайник', place: Z, visible: true}],
  characters: [{id: 'npc1', title: 'Торговец', icon: '🧑', place: {kind: 'circle', lat: 50.002, lon: 10.0, radiusM: 5, playerRadiusM: 10, exitBufferPct: 15}, commands: [{id: 'talk', title: 'Поговорить'}]}],
  vars: [{id: 'got', kind: 'text', initial: ''}],
  script: {code},
});
const at = (lat, from) => [0, 1, 2, 3].map(i => [from + i * 1000, {type: 'gps', lat, lon: 10.0, accuracy: 3}]);
function run(q, steps) {
  let st = newGame(q, 'p'); const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const CODE = `onEnter("cache", function () { ask("search", "Обыскать?", ["Да", "Позже"], ["yes", "later"]); });
onAnswer("search", function (a) { set("got", a); });
onCommand("npc1", "talk", function () { ask("offer", "Поможешь?", ["Да", "Нет"]); });
onAnswer("offer", function (a) { set("got", "offer:" + a); });`;

test('a zone question is withdrawn when the player walks away; the scenario hears «left»; it comes back on re-entry', () => {
  const q = quest(CODE);
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000)]);
  assert.ok(r.st.asks.search, 'asked in the zone');
  assert.deepEqual(r.st.asks.search.near, {zone: 'cache'});
  const away = run(q, [[0, {type: 'start'}], ...at(50.0, 1000), ...at(50.0015, 10000)]);
  assert.equal(away.st.asks.search, undefined, 'withdrawn');
  assert.equal(away.st.vars.got, ASK_LEFT);
  assert.ok(away.notes.some(n => n.type === 'answered' && n.node === 'search' && n.value === 'left'));
  const back = run(q, [[0, {type: 'start'}], ...at(50.0, 1000), ...at(50.0015, 10000), ...at(50.0, 20000)]);
  assert.ok(back.st.asks.search, 'asked again on the way back');
});

test('a character question goes when he walks away from the character', () => {
  const q = quest(CODE);
  const near = run(q, [[0, {type: 'start'}], ...at(50.002, 1000), [6000, {type: 'command', obj: 'npc1', command: 'talk'}]]);
  assert.deepEqual(near.st.asks.offer?.near, {char: 'npc1'});
  const far = run(q, [[0, {type: 'start'}], ...at(50.002, 1000), [6000, {type: 'command', obj: 'npc1', command: 'talk'}], ...at(50.0035, 10000)]);
  assert.equal(far.st.asks.offer, undefined);
  assert.equal(far.st.vars.got, 'offer:left');
});

test('{near: null} keeps a question open anywhere; a question of the plain script is not bound', () => {
  const q = quest(`onEnter("cache", function () { ask("search", "Обыскать?", ["Да"], null, {near: null}); });
onStart(function () { ask("intro", "Готов?", ["Да"]); });`);
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000), ...at(50.0015, 10000)]);
  assert.ok(r.st.asks.search, 'kept');
  assert.ok(r.st.asks.intro, 'not bound');
  assert.equal(r.st.asks.intro.near, undefined);
});

test('zoneTitle: the player sees the game name of a zone on the map, card and question', () => {
  const q = quest(`onStart(function () { zoneTitle("cache", "Тайник «Кварц»"); });
onEnter("cache", function () { ask("search", "Обыскать?", ["Да"]); });`);
  q.zones[0].text = 'Здесь лежит припас.';
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000)]);
  assert.equal(r.view.near.find(z => z.id === 'cache').title, 'Тайник «Кварц»');
  assert.equal(r.view.zones.find(z => z.id === 'cache').title, 'Тайник «Кварц»');
  assert.deepEqual(r.view.asks[0].place, {id: 'cache', title: 'Тайник «Кварц»'});
  const back = run(quest(`onStart(function () { zoneTitle("cache", "X"); zoneTitle("cache", ""); });`), [[0, {type: 'start'}]]);
  assert.equal(back.view.zones.find(z => z.id === 'cache').title, 'Тайник');
});

test('the map bar button says the action the scenario names ({button: "Обыскать"}); none → no field', () => {
  const q = quest(`onEnter("cache", function () { ask("search", "Обыскать?", ["Да"], null, {button: "Обыскать"}); });
onStart(function () { ask("intro", "Готов?", ["Да"]); });`);
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000)]);
  assert.equal(r.view.asks.find(a => a.id === 'search').button, 'Обыскать');
  assert.equal(r.view.asks.find(a => a.id === 'intro').button, undefined);
});

test('the diary keeps a question once when it is asked again after walking away (field test 2)', () => {
  const q = quest(CODE);
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000), ...at(50.0015, 10000), ...at(50.0, 20000)]);
  assert.ok(r.st.asks.search, 'asked again');
  assert.equal(r.st.diary.filter(d => d.kind === 'ask' && d.ask === 'search').length, 1);
});

// owner 2027-01-01: how loudly the panel calls — ready levels (quiet / normal / strong) and a label, never CSS
import {EMPHASIS} from '../public/engine/game.js';
import {withoutTitle, waitingQuestions} from '../public/player/invites.js';
test('emphasis: normal by default, strong with its label; an unknown level is a script error, nothing asked', () => {
  const q = quest(`onEnter("cache", function () { ask("search", "Тайник: обыскать?", ["Да", "Отмена"], null, {emphasis: "strong", tag: "Важно"}); });
onStart(function () { ask("intro", "Готов?", ["Да"]); });`);
  const r = run(q, [[0, {type: 'start'}], ...at(50.0, 1000)]);
  const s = r.view.asks.find(a => a.id === 'search');
  assert.equal(s.emphasis, 'strong'); assert.equal(s.tag, 'Важно');
  assert.equal(r.view.asks.find(a => a.id === 'intro').emphasis, 'normal');
  const bad = run(quest(`onStart(function () { ask("odd", "?", ["Да"], null, {emphasis: "loud"}); });`), [[0, {type: 'start'}]]);
  assert.ok(!bad.st.asks.odd, 'an unknown level asks nothing');
  assert.ok(bad.notes.some(n => /emphasis/.test(JSON.stringify(n))));
  assert.deepEqual([...EMPHASIS], ['quiet', 'normal', 'strong']);
  assert.equal(waitingQuestions(r.view, ['ask:search'])[0].emphasis, 'strong', 'the strip pulses too');
});
test('the question does not repeat its heading (D-112)', () => {
  assert.equal(withoutTitle('Почтовый тайник: забрать и оставить шифровку?', 'Почтовый тайник'), 'Забрать и оставить шифровку?');
  assert.equal(withoutTitle('Тайник — обыскать?', 'Тайник'), 'Обыскать?');
  assert.equal(withoutTitle('Тайники рядом?', 'Тайник'), 'Тайники рядом?', 'a word that only starts the same stays');
  assert.equal(withoutTitle('Обыскать?', ''), 'Обыскать?');
});

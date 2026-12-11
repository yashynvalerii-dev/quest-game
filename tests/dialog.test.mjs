// Ink dialogues of characters (owner 2026-12-06: «Да, Ink — берём проверенные решения»).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {compileDialog} from '../public/engine/dialog.js';
import {validateQuest} from '../public/quest/format.js';
import {logicFindings} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';

const at = (lat, lon) => ({kind: 'circle', lat, lon, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15});
const DIALOG = `Торговец: {Чего надо?|Снова ты?}
* [Купить аптечку] Держи.
  ~ give("kit")
* {has("key")} [Показать ключ] Откуда он у тебя?!
  ~ add("coins", 5)
+ [Уйти]`;
const quest = (code = '') => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-d', title: 'd', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'coins', kind: 'number', initial: 0}, {id: 'talked', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], zones: [],
  items: [{id: 'kit-class', title: 'Аптечка', props: {}}, {id: 'kit', of: 'kit-class'}, {id: 'key-class', title: 'Ключ', props: {}}, {id: 'key', of: 'key-class', start: {where: 'player'}}],
  characters: [{id: 'trader', title: 'Торговец', icon: '🧙', place: at(50, 10), dialog: DIALOG}],
  script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events) {
  let st = newGame(q, 'p'); let t = T; const notes = [];
  st = apply(q, st, {type: 'start', at: t}).state;
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));

test('a character with a dialogue has «Поговорить» near; the talk shows lines and answers, acts through the game API', () => {
  const q = quest('onDialogEnd("trader", function () { add("talked", 1); });');
  let {st, view} = play(q, near);
  assert.ok(view.near[0].commands.some(c => c.id === 'talk'));
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}]));
  assert.deepEqual(view.talk.lines, ['Торговец: Чего надо?']);
  assert.deepEqual(view.talk.choices, ['Купить аптечку', 'Показать ключ', 'Уйти']);
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}, {type: 'talk-choice', option: 1}]));
  assert.equal(st.vars.coins, 5);
  assert.equal(view.talk.ended, true);
  ({st, view} = play(q, [...near, {type: 'command', obj: 'trader', command: 'talk'}, {type: 'talk-choice', option: 0}, {type: 'talk-close'},
    {type: 'command', obj: 'trader', command: 'talk'}]));
  assert.equal(st.items.kit.at, 'player'); // give("kit") from Ink
  assert.equal(st.vars.talked, 1); // onDialogEnd
  assert.deepEqual(view.talk.lines, ['Торговец: Снова ты?']); // Ink remembers
  assert.deepEqual(view.talk.choices, ['Показать ключ', 'Уйти']); // «*» answers once
  assert.ok(st.diary.some(d => d.kind === 'talk' && d.me && d.text === 'Купить аптечку'));
});

test('far away there is no talk; the block «начать диалог» opens it anyway; the robot can talk', () => {
  const q = quest('onStart(function () { talk("trader"); });');
  const {view} = play(q, []);
  assert.ok(view.talk);
  const far = play(quest(), [{type: 'command', obj: 'trader', command: 'talk'}]);
  assert.ok(!far.view.talk);
  const r = explore(quest(), {maxStates: 400});
  assert.ok(r.states > 3);
});

test('Ink errors are found with the scenarist\'s line numbers; the format and the analyzer check dialogues', () => {
  assert.deepEqual(compileDialog(DIALOG).errors, []);
  const bad = compileDialog('Привет\n* [Туда] -> nowhere');
  assert.match(bad.errors[0], /line 2/);
  const q = quest();
  q.characters[0].dialog = 'Привет\n* [Туда] -> nowhere';
  assert.ok(validateQuest(q).issues.some(i => i.code === 'character.dialog'));
  const plain = {...quest(), characters: [{id: 'g', title: 'Стража', place: at(50, 10)}]};
  assert.ok(logicFindings(plain, 'onStart(function () { talk("g"); });').some(f => f.code === 'an.no-dialog'));
});

test('the player\'s name and team: typed at the entrance, in the blocks and in Ink; the lab can rename / move a player', () => {
  const q = quest('onStart(function () { set("coins", playerTeam() === "B" ? 1 : 2); });');
  q.characters[0].dialog = '{Привет, {playerName()}!|Снова ты, {playerName()}?}\n+ [Уйти]';
  let st = newGame(q, 'uid-1', {name: 'Валера', team: 'B'});
  st = apply(q, st, {type: 'start', at: T}).state;
  assert.equal(st.vars.coins, 1);
  for (const [i, ev] of [...near, {type: 'command', obj: 'trader', command: 'talk'}].entries()) st = apply(q, st, {...ev, at: T + 1000 * (i + 1)}).state;
  assert.deepEqual(viewOf(q, st).talk.lines, ['Привет, Валера!']);
  st = apply(q, st, {type: 'profile', name: 'Игрок 2', at: T + 9000}).state;
  assert.deepEqual(st.me, {name: 'Игрок 2', team: 'B'});
  assert.equal(newGame(q, 'p7').me, undefined); // no profile — the id stands for the name
});

// Ink ↔ the scenario's own functions (owner 2026-12-07 «делаем по стандартам игровой индустрии»): Ink speaks, the blocks
// keep the rules and the tables — the scenario department's acceptance: price from the table, one purchase = one thing
// and one price, not enough money — nothing changes, a re-shown menu never repeats a purchase.
const TRADE = `var buyPrices;
var sold = 0;
onStart(function () { buyPrices = {ammo: 30}; set("coins", 50); });
onDialogEnd("trader", function () { buyPrices["ammo"] = 20; });
function price(item) { if (__qgGet(buyPrices, item) === null) { error("нет цены у " + item); } return buyPrices[item]; }
function buy(item) { var p = price(item); if (get("coins") < p) { return false; } add("coins", -p); spawn(item, "player"); sold = sold + 1; return true; }`;
const SHOP = `-> menu
=== menu ===
Патроны: {price("ammo")} монет.
+ [Купить]
  ~ temp ok = buy("ammo")
  {ok: Куплено.|Не хватает денег.}
  -> menu
+ [Что почём?] {price("none")}
+ [Уйти] -> END`;

test('Ink calls the scenario\'s own functions: the price from the table, buy once per choice, the table changes — the dialogue follows', () => {
  const q = {...quest(TRADE), items: [{id: 'ammo', title: 'Патроны', props: {}}]};
  q.characters = [{...q.characters[0], dialog: SHOP}];
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  const talk = {type: 'command', obj: 'trader', command: 'talk'};
  let {st, view} = play(q, [...near, talk]);
  assert.deepEqual(view.talk.lines, ['Патроны: 30 монет.']);
  ({st, view} = play(q, [...near, talk, {type: 'talk-choice', option: 0}]));
  assert.deepEqual(view.talk.lines, ['Куплено.', 'Патроны: 30 монет.']);
  assert.equal(st.vars.coins, 20);
  assert.equal(Object.values(st.items).filter(v => v.tpl === 'ammo' && v.at === 'player').length, 1);
  assert.equal(st.mem.sold, 1); // the script's memory keeps what the function changed
  ({st, view} = play(q, [...near, talk, {type: 'talk-choice', option: 0}, {type: 'talk-choice', option: 0}]));
  assert.deepEqual(view.talk.lines, ['Не хватает денег.', 'Патроны: 30 монет.']);
  assert.equal(st.vars.coins, 20); // nothing changed
  assert.equal(st.mem.sold, 1);
  // the table changes (a handler) — the same dialogue says the new price
  ({st, view} = play(q, [...near, talk, {type: 'talk-choice', option: 0}, {type: 'talk-close'}, talk, {type: 'talk-choice', option: 0}]));
  assert.deepEqual(view.talk.lines, ['Куплено.', 'Патроны: 20 монет.']);
  assert.equal(st.vars.coins, 0);
  assert.equal(st.mem.sold, 2);
  assert.equal(st.mem.buyPrices.ammo, 20);
  // no price — an error, the talk stops, nothing is given
  const bad = play(q, [...near, talk, {type: 'talk-choice', option: 1}]);
  assert.equal(bad.view.talk, null);
  assert.ok(bad.notes.some(n => n.type === 'script-error' && /нет цены у none/.test(n.message)));
  assert.equal(bad.st.vars.coins, 50);
});

test('the dialogue checks the scenario\'s functions while typing: an unknown one, a wrong number of arguments', () => {
  const fns = [{name: 'price', params: ['item']}];
  assert.deepEqual(compileDialog('Цена {price("a")}', fns).errors, []);
  assert.ok(compileDialog('Цена {cost("a")}', fns).errors.length);
  assert.ok(compileDialog('Цена {price("a", 2)}', fns).errors.length);
  const q = {...quest('function price(i) { return 1; }'), characters: [{...quest().characters[0], dialog: 'Цена {cost("a")}'}]};
  assert.ok(validateQuest(q).issues.some(e => e.code === 'character.dialog'));
});

test('talk() from a handler opens after the handler — its functions see what the handler just remembered', () => {
  const q = quest('var greeting = "";\nonStart(function () { greeting = "Здравствуй"; talk("trader"); });\nfunction hello() { return greeting; }');
  q.characters = [{...q.characters[0], dialog: '{hello()}, путник.\n+ [Уйти]'}];
  const {view} = play(q, []);
  assert.deepEqual(view.talk.lines, ['Здравствуй, путник.']);
});

test('walking away from the one you talk to ends the talk; a choice away is refused; a scenario-opened talk is remote', () => {
  const q = quest('onDialogEnd("trader", function () { add("talked", 1); });');
  const talk = {type: 'command', obj: 'trader', command: 'talk'};
  const away = [1, 2, 3, 4].map(() => ({type: 'gps', lat: 50.01, lon: 10, accuracy: 3}));
  let r = play(q, [...near, talk, ...away]);
  assert.equal(r.view.talk, null, 'closed when he left');
  assert.equal(r.st.vars.talked, 1, 'onDialogEnd once');
  assert.ok(r.notes.some(n => n.type === 'char-far'));
  r = play(q, [...near, talk, ...away, {type: 'talk-choice', option: 0}]);
  assert.ok(r.notes.some(n => n.type === 'refused' && n.reason === 'no-such-answer'), 'nothing to choose — the talk is over');
  assert.equal(r.st.vars.talked, 1);
  // a small GPS jitter at the border does not cut it (the exit buffer)
  r = play(q, [...near, talk, ...[1, 2, 3].map(() => ({type: 'gps', lat: 50.0001, lon: 10, accuracy: 3}))]);
  assert.ok(r.view.talk);
  // opened by the scenario (a call): not bound to the distance
  const remote = play(quest('onStart(function () { talk("trader"); });'), [...away, {type: 'talk-choice', option: 0}]);
  assert.ok(!remote.notes.some(n => n.type === 'refused'));
});

// «Только чтение» (owner 2026-12-07 «Делаем», D-035; the scenario department's letter 17:20): Ink's own contract —
// lookahead-safe functions only read. Prices in answer labels; an action never runs while the menu is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {scriptFunctions} from '../public/engine/script.js';
import {logicFindings} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';

const at = {kind: 'circle', lat: 50, lon: 10, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, dialog) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-p', title: 'p', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'coins', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], zones: [],
  items: [{id: 'class2', title: 'Шестерёнка', props: {}}], characters: [{id: 'npc1', title: 'Торговец', place: at, dialog}], script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));
const talk = {type: 'command', obj: 'npc1', command: 'talk'};
function play(q, events) {
  let st = newGame(q, 'p'); let t = T; const notes = [];
  st = apply(q, st, {type: 'start', at: t}).state;
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const CODE = `var buyPrices; var sold = 0; var peeked = 0;
onStart(function () { buyPrices = {class2: 30}; set("coins", 50); });
function price(item) { if (__qgGet(buyPrices, item) === null) { error("нет цены у " + item); } return __qgGet(buyPrices, item); }
pure("price");
function buy(item) { var p = price(item); if (get("coins") < p) { return false; } add("coins", -p); spawn(item, "player"); sold = sold + 1; return true; }
function sneaky(item) { peeked = peeked + 1; return 1; }
pure("sneaky");
function greedy(item) { add("coins", 1); return 1; }
pure("greedy");`;
const SHOP = (label = '{price("class2")}') => `-> shop
=== shop ===
~ temp ok = false
Монет: {get("coins")}.
+ [Шестерёнка — ${label} монет]
    ~ ok = buy("class2")
    {ok: Вот твоя шестерёнка.|Не хватает денег.}
    -> shop
+ {get("coins") >= price("class2")} [Купить подешевле? Нет]
    -> shop
+ [Уйти] -> END`;
const copies = st => Object.values(st.items).filter(v => v.tpl === 'class2').length;

test('pure functions are known to the scenario; the analyzer checks the name', () => {
  const f = Object.fromEntries(scriptFunctions(CODE).map(x => [x.name, x]));
  assert.equal(f.price.pure, true);
  assert.equal(Boolean(f.buy.pure), false);
  assert.ok(logicFindings(quest('pure("nope");', SHOP()), 'pure("nope");').some(x => x.code === 'an.pure-no-function'));
});

test('a price in an answer label and in a condition; the action runs only on the chosen answer; the table follows', () => {
  const q = quest(CODE, SHOP());
  let r = play(q, [...near, talk]);
  assert.deepEqual(r.view.talk.choices, ['Шестерёнка — 30 монет', 'Купить подешевле? Нет', 'Уйти']);
  assert.equal(r.st.vars.coins, 50); // showing the menu bought nothing
  assert.equal(copies(r.st), 0);
  r = play(q, [...near, talk, {type: 'talk-choice', option: 0}]);
  assert.equal(r.st.vars.coins, 20);
  assert.equal(copies(r.st), 1);
  assert.equal(r.st.mem.sold, 1);
  assert.deepEqual(r.view.talk.choices, ['Шестерёнка — 30 монет', 'Уйти']); // not enough for the condition now
  r = play(q, [...near, talk, {type: 'talk-choice', option: 0}, {type: 'talk-choice', option: 0}]);
  assert.equal(r.st.vars.coins, 20); // not enough — nothing changes
  assert.equal(copies(r.st), 1);
  // the table changes — the label follows without touching Ink
  const q2 = quest(CODE.replace('{class2: 30}', '{class2: 45}'), SHOP());
  assert.deepEqual(play(q2, [...near, talk]).view.talk.choices[0], 'Шестерёнка — 45 монет');
});

test('a «pure» function that changes something is refused, and nothing changes; an action in a label is explained', () => {
  for (const label of ['{sneaky("class2")}', '{greedy("class2")}']) {
    const r = play(quest(CODE, SHOP(label)), [...near, talk]);
    assert.equal(r.view.talk, null);
    assert.equal(r.st.vars.coins, 50);
    assert.equal(r.st.mem?.peeked ?? 0, 0);
    assert.ok(r.notes.some(n => n.type === 'script-error' && n.reason === 'script/pure-write'), label);
  }
  const r = play(quest(CODE, SHOP('{buy("class2")}')), [...near, talk]);
  assert.equal(r.st.vars.coins, 50);
  assert.equal(copies(r.st), 0);
  const e = r.notes.find(n => n.type === 'script-error');
  assert.equal(e.reason, 'dialog/action-in-text');
  assert.match(e.message, /buy\(\) is called inside text or an answer label/);
});

test('the robot plays the shop without errors', () => {
  const r = explore(quest(CODE, SHOP()));
  assert.deepEqual(r.scriptErrors, []);
});

test('the read-only sandbox is shared but never stale: an action changes the table, the next label shows it; another game — its own values', () => {
  const code = `${CODE}\nfunction discount(item) { __qgSet(buyPrices, item, 12); return true; }`;
  const shop = SHOP().replace('+ [Уйти] -> END', '+ [Скидка]\n    ~ temp d = discount("class2")\n    -> shop\n+ [Уйти] -> END');
  const q = quest(code, shop);
  const r = play(q, [...near, talk, {type: 'talk-choice', option: 2}]);
  assert.equal(r.view.talk.choices[0], 'Шестерёнка — 12 монет');
  assert.equal(play(q, [...near, talk]).view.talk.choices[0], 'Шестерёнка — 30 монет'); // a new game: 30 again
});

test('the robot gives the same result in the background runner as right here', async () => {
  const {runRobot} = await import('../public/editor/robot-run.js');
  const q = quest(CODE, SHOP());
  const a = explore(q);
  const b = await runRobot(q).done;
  assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
});

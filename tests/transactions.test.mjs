// Transactions (owner 2026-12-07 «Делаем», D-034): the scenario's reaction to one event and one step of a talk are all
// or nothing — the scenario department's acceptance (letter 2026-12-07 12:52): a purchase takes exactly one price and
// gives exactly one thing; an unknown class, an error after the first change — no partial changes, no events published.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';

const at = {kind: 'circle', lat: 50, lon: 10, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, dialog = null) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-t', title: 't', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'coins', kind: 'number', initial: 0}, {id: 'log', kind: 'text', initial: ''}],
  participants: [], nodes: [], edges: [], zones: [], items: [{id: 'ammo', title: 'Патроны', props: {}}],
  characters: [{id: 'trader', title: 'Торговец', place: at, ...(dialog ? {dialog} : {})}], script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
const near = [1, 2, 3].map(() => ({type: 'gps', lat: 50, lon: 10, accuracy: 3}));
function play(q, events) {
  let st = newGame(q, 'p'); let t = T; const all = [];
  const r0 = apply(q, st, {type: 'start', at: t}); st = r0.state; all.push(r0.notes);
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; all.push(r.notes); }
  return {st, notes: all, view: viewOf(q, st)};
}
const copies = st => Object.values(st.items).filter(v => v.tpl === 'ammo').length;

test('a handler that fails after its first change leaves nothing: no money taken, no thing, no event, no diary', () => {
  const q = quest(`var sold = 0;
onStart(function () { set("coins", 50); });
onSignal("buy", function () { add("coins", -30); sold = sold + 1; say("Куплено"); spawn("nothing", "player"); });
onGet("ammo", function () { set("log", "got"); });
onCommand("trader", "take", function () {});`);
  const before = play(q, []).st;
  const r = play(quest(q.script.code.replace('onStart(function () { set("coins", 50); });', 'onStart(function () { set("coins", 50); signal("buy"); });')), []);
  // the start reaction is one transaction: the signal chain failed → even set("coins", 50) of the same reaction is undone
  assert.equal(r.st.vars.coins, 0);
  assert.equal(copies(r.st), copies(before));
  assert.equal(r.st.mem?.sold ?? 0, 0);
  assert.ok(!r.st.diary.some(d => d.text === 'Куплено'));
  assert.ok(r.notes[0].some(n => n.type === 'script-error'));
  assert.ok(!r.notes[0].some(n => n.type === 'item-got' || n.type === 'message'));
});

test('a later event is its own transaction: the earlier reaction stays, the failed one is undone', () => {
  const q = quest(`onStart(function () { set("coins", 50); });
onSignal("buy", function () { add("coins", -30); error("нет цены"); });
onEnter("z", function () { signal("buy"); });`);
  q.zones = [{id: 'z', title: 'Z', place: at, visible: true}];
  const r = play(q, near);
  assert.equal(r.st.vars.coins, 50);
  assert.ok(r.notes.flat().some(n => n.type === 'script-error' && /нет цены/.test(n.message)));
  assert.ok(r.st.zones.z?.inside, 'the player own step (came into the zone) stays');
});

const TRADE = `var buyPrices; var sold = 0;
onStart(function () { buyPrices = {ammo: 30, broken: 10}; set("coins", 50); });
function price(item) { if (__qgGet(buyPrices, item) === null) { error("нет цены у " + item); } return __qgGet(buyPrices, item); }
function buy(item) { var p = price(item); if (get("coins") < p) { return false; } add("coins", -p); sold = sold + 1; spawn(item, "player"); return true; }`;
const SHOP = `-> menu
=== menu ===
Монет: {get("coins")}.
+ [Патроны]
  ~ temp ok = buy("ammo")
  {ok: Держи.|Не хватает.}
  -> menu
+ [Сломанное]
  ~ temp ok2 = buy("broken")
  -> menu
+ [Уйти] -> END`;
const talk = {type: 'command', obj: 'trader', command: 'talk'};

test('Ink: one purchase — one price, one thing; not enough — nothing; a failing purchase — nothing at all', () => {
  const q = quest(TRADE, SHOP);
  let r = play(q, [...near, talk, {type: 'talk-choice', option: 0}]);
  assert.equal(r.st.vars.coins, 20);
  assert.equal(copies(r.st), 1);
  assert.equal(r.st.mem.sold, 1);
  r = play(q, [...near, talk, {type: 'talk-choice', option: 0}, {type: 'talk-choice', option: 0}]);
  assert.equal(r.st.vars.coins, 20);
  assert.equal(copies(r.st), 1);
  // «broken»: the price is taken, the class does not exist — spawn fails after add → the whole step is undone
  r = play(q, [...near, talk, {type: 'talk-choice', option: 1}]);
  assert.equal(r.st.vars.coins, 50);
  assert.equal(copies(r.st), 0);
  assert.equal(r.st.mem.sold, 0);
  assert.equal(r.view.talk, null);
  assert.ok(r.notes.flat().some(n => n.type === 'script-error'));
  assert.ok(!r.notes.flat().some(n => n.type === 'item-got'));
});

test('a saved game comes back without running anything again; the same events give the same game', () => {
  const q = quest(TRADE, SHOP);
  const a = play(q, [...near, talk, {type: 'talk-choice', option: 1}, talk, {type: 'talk-choice', option: 0}]);
  const b = play(q, [...near, talk, {type: 'talk-choice', option: 1}, talk, {type: 'talk-choice', option: 0}]);
  assert.deepEqual(a.st, b.st);
  const saved = JSON.parse(JSON.stringify(a.st));
  const back = apply(q, saved, {type: 'talk-close', at: T + 99000});
  assert.equal(back.state.vars.coins, 20);
  assert.equal(copies(back.state), 1);
});

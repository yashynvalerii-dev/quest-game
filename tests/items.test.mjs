// K2 — items, where they are, the backpack (docs/SCENARIO_LANGUAGE.md): format, engine, API, analysis.
import {test} from 'node:test';
import {asThings} from './things.mjs';
import assert from 'node:assert/strict';

const {newGame, apply, viewOf} = await import('../public/engine/game.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {validateQuest} = await import('../public/quest/format.js');
const {logicFindings} = await import('../public/editor/analyze.js');
const {explore} = await import('../public/engine/robot.js');

const T0 = Date.UTC(2026, 10, 29, 10, 0);
function pirate(code) {
  const q = demoQuest({south: 10, west: 20, north: 10.01, east: 20.015});
  q.items = asThings([
    {id: 'key', title: 'Ключ', icon: '🗝️', props: {weight: 0.1}, start: {where: 'step', step: 't1'}},
    {id: 'chest', title: 'Сундук', icon: '🧰', props: {open: false, gold: 100}, start: {where: 'nowhere'}},
    {id: 'map', title: 'Карта-обрывок', icon: '🗺️', start: {where: 'player'}},
  ]);
  q.vars = [...q.vars, {id: 'gold', kind: 'number', initial: 0}];
  q.script = {code};
  return q;
}

test('items: start places, the backpack and things on the map in the view', () => {
  const q = pirate('');
  assert.deepEqual(validateQuest(q).issues.filter(i => i.code.startsWith('item') || i.code === 'quest.items'), []);
  const st = newGame(q, 'p1');
  assert.deepEqual(Object.fromEntries(Object.entries(st.items).map(([k, v]) => [k, v.at])), {key: 'step:t1', chest: 'nowhere', map: 'player'});
  const v = viewOf(q, st);
  assert.deepEqual(v.bag.map(i => i.id), ['map']);
  assert.deepEqual(v.onMap.map(i => [i.id, Number.isFinite(i.place.lat)]), [['key', true]]);
});

test('script: give / take / place / has / prop / setProp / backpack; onGet and onLose fire; the diary tells the player', () => {
  const q = pirate([
    "onDone('t1', function () { give('key'); place('chest', 't2'); });",
    "onGet('key', function (item) { set('gold', prop('chest', 'gold')); say('Ключ подошёл? ' + has('key') + ' / ' + backpack().length); });",
    "onLose('map', function () { say('Карта потеряна'); });",
    "onStart(function () { take('map'); setProp('chest', 'open', true); });",
  ].join('\n'));
  let st = apply(q, newGame(q, 'p1'), {type: 'start', at: T0}).state;
  assert.equal(st.items.map.at, 'nowhere');
  assert.equal(st.items.chest.props.open, true);
  assert.ok(st.diary.some(d => d.kind === 'item' && d.got === false && d.text === 'Карта-обрывок'));
  assert.ok(st.diary.some(d => d.text === 'Карта потеряна'));
  const place = q.nodes.find(n => n.id === 't1').place;
  for (let i = 0; i < 4; i++) st = apply(q, st, {type: 'gps', lat: place.lat, lon: place.lon, accuracy: 3, at: T0 + 1000 * (i + 1)}).state;
  st = apply(q, st, {type: 'confirm', node: 't1', at: T0 + 6000}).state;
  assert.equal(st.items.key.at, 'player');
  assert.equal(st.items.chest.at, 'step:t2');
  assert.equal(st.vars.gold, 100);
  assert.ok(st.diary.some(d => d.text === 'Ключ подошёл? true / 1'));
  assert.deepEqual(viewOf(q, st).bag.map(i => i.id), ['key']);
  // an unknown item is a script error, the game goes on
  const bad = pirate("onStart(function () { give('ghost'); });");
  const r = apply(bad, newGame(bad, 'p1'), {type: 'start', at: T0});
  assert.ok(r.notes.some(n => n.type === 'script-error' && /ghost/.test(n.message)));
});

test('validator and logic check: unknown items, missing properties, bad start places', () => {
  const q = pirate("onStart(function () { give('ghost'); var w = prop('key', 'colour'); setProp('chest', 'lock', 1); var l = prop('chest', 'lock'); place('key', 'nowhere-step'); });");
  const c = logicFindings(q, q.script.code).map(f => f.code);
  assert.ok(c.includes('an.no-item') && c.includes('an.no-prop') && c.includes('an.open-no-step'), c.join());
  assert.equal(c.filter(x => x === 'an.no-prop').length, 1); // lock is set by the script first
  const v = pirate('');
  v.items.push({id: 'key', title: 'Дубль'}, {id: 'bad id', title: 'x'}, {id: 'p', title: 'P', start: {where: 'step', step: 'zzz'}}, {id: 'q', title: 'Q', props: {'bad key': 1}});
  const codes = validateQuest(v).issues.map(i => i.code);
  assert.ok(codes.includes('item.id') && codes.includes('item.start') && codes.includes('item.props'), codes.join());
});

test('the robot plays a quest with items and finds no errors', () => {
  const q = pirate("onDone('t1', function () { give('key'); }); onGet('key', function () { add('gold', 10); });");
  const r = explore(q);
  assert.deepEqual(r.scriptErrors, []);
  assert.deepEqual(r.finishes.never, []);
});

test('a trader from elementary blocks (scenario department 30.11): sell the backpack, buy a key — loops over items work', () => {
  const q = pirate([
    "onArrive('t1', function () {",
    "  var bag = backpack(); var total = 0;",
    "  for (var i = 0; i < bag.length; i++) { var p = prop(bag[i], 'price'); if (p) { total += p; take(bag[i]); } }",
    "  if (total > 0) { add('gold', total); say('Купил за ' + total); }",
    "  if (get('gold') >= 100 && !has('key')) { add('gold', -100); give('key'); say('Вот ' + itemTitle('key')); }",
    "});",
  ].join('\n'));
  q.items = asThings([{id: 'shell', title: 'Ракушка', icon: '🐚', props: {price: 60}, start: {where: 'player'}},
    {id: 'pearl', title: 'Жемчуг', icon: '⚪', props: {price: 70}, start: {where: 'player'}},
    {id: 'key', title: 'Ключ', icon: '🗝️', start: {where: 'nowhere'}}]);
  let st = apply(q, newGame(q, 'p1'), {type: 'start', at: T0}).state;
  const place = q.nodes.find(n => n.id === 't1').place;
  for (let i = 0; i < 4; i++) st = apply(q, st, {type: 'gps', lat: place.lat, lon: place.lon, accuracy: 3, at: T0 + 1000 * (i + 1)}).state;
  assert.deepEqual(viewOf(q, st).bag.map(i => i.id), ['key']);
  assert.equal(st.vars.gold, 30);
  assert.ok(st.diary.some(d => d.text === 'Купил за 130') && st.diary.some(d => d.text === 'Вот Ключ'));
});

test('item classes: a class is no thing for the blocks, spawn wants a class; instances take class values and own ones', async () => {
  const {logicFindings} = await import('../public/editor/analyze.js');
  const {newGame, itemDef} = await import('../public/engine/game.js');
  const {validateQuest} = await import('../public/quest/format.js');
  const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-cl', title: 'c', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [], participants: [], nodes: [{id: 'end', type: 'finish', text: 'Конец'}], edges: [], zones: [],
    items: [{id: 'gear', title: 'Шестерёнка', icon: '⚙️', props: {size: 1, ok: true}},
      {id: 'g1', of: 'gear', start: {where: 'player'}},
      {id: 'g2', of: 'gear', title: 'Большая шестерёнка', props: {size: 3}, start: {where: 'nowhere'}}], script: {code: ''}};
  const codes = c => logicFindings(q, c).map(f => f.code);
  assert.ok(codes('onStart(function () { give("gear"); });').includes('an.class-as-thing'));
  assert.ok(!codes('onStart(function () { give("g1"); });').includes('an.class-as-thing'));
  assert.ok(codes('onStart(function () { spawn("g1", "player"); });').includes('an.no-class'));
  assert.ok(!codes('onStart(function () { spawn("gear", "player"); });').includes('an.no-class'));
  assert.ok(!codes('onGet("gear", function () {});').includes('an.class-as-thing'));
  assert.ok(!codes('onStart(function () { set("x", prop("g1", "ok")); });').includes('an.no-prop'));
  const st = newGame(q, 'p');
  assert.deepEqual(Object.keys(st.items).sort(), ['g1', 'g2']); // the class lies nowhere
  assert.deepEqual(st.items.g1.props, {size: 1, ok: true});
  assert.deepEqual(st.items.g2.props, {size: 3, ok: true});
  assert.equal(itemDef(q, st, 'g1').title, 'Шестерёнка');
  assert.equal(itemDef(q, st, 'g2').title, 'Большая шестерёнка');
  assert.equal(itemDef(q, st, 'g2').icon, '⚙️');
  const bad = {...q, items: [...q.items, {id: 'g3', of: 'nope'}, {id: 'x', title: 'x', start: {where: 'player'}}]};
  const issues = validateQuest(bad).issues.map(i => i.code);
  assert.ok(issues.includes('item.of'));
  assert.ok(issues.includes('item.class-start'));
});

test('a hidden thing is not on the map but is found nearby; the class sets it, an instance or a block changes it', async () => {
  const {newGame, apply, viewOf} = await import('../public/engine/game.js');
  const {validateQuest} = await import('../public/quest/format.js');
  const zone = (id, lat) => ({id, title: id, place: {kind: 'circle', lat, lon: 10, radiusM: 15, playerRadiusM: 5, exitBufferPct: 15}});
  const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-h', title: 'h', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [], participants: [], nodes: [], edges: [], zones: [zone('z1', 50), zone('z2', 50.01)],
    items: [{id: 'loot', title: 'Добыча', icon: '💰', hidden: true, props: {}},
      {id: 'l1', of: 'loot', start: {where: 'step', step: 'z1'}},
      {id: 'l2', of: 'loot', hidden: false, start: {where: 'step', step: 'z2'}}],
    script: {code: 'onEnter("z2", function () { setItemHidden("l2", true); });'}};
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code), []);
  let st = newGame(q, 'p');
  const T = Date.UTC(2026, 0, 3, 10, 0);
  st = apply(q, st, {type: 'start', at: T}).state;
  assert.deepEqual(viewOf(q, st).onMap.map(i => i.id), ['l2']); // l1 hidden by its class, l2 shown by its own choice
  st = apply(q, st, {type: 'gps', lat: 50, lon: 10, accuracy: 5, at: T + 1000}).state;
  assert.ok(viewOf(q, st).near.some(n => n.id === 'l1')); // found nearby, with «Взять»
  st = apply(q, st, {type: 'gps', lat: 50.01, lon: 10, accuracy: 5, at: T + 2000}).state;
  st = apply(q, st, {type: 'gps', lat: 50.01, lon: 10, accuracy: 5, at: T + 12000}).state;
  assert.deepEqual(viewOf(q, st).onMap.map(i => i.id), []); // the block hid l2
});

test('Blockly «случайное целое» (Math.random) is the game\'s repeatable chance: the same game, the same number', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const q = (player) => ({q: {format: 'quest-game/scenario', formatVersion: 2, id: 'r', title: 'r', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [{id: 'a', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], items: [],
    script: {code: 'function mathRandomInt(a, b) { return Math.floor(Math.random() * (b - a + 1) + a); }\nonStart(function () { set("a", mathRandomInt(1, 1000000)); });'}}, player});
  const roll = ({q, player}) => apply(q, newGame(q, player), {type: 'start', at: 1}).state.vars.a;
  assert.equal(roll(q('p')), roll(q('p')));
  assert.notEqual(roll(q('p')), roll(q('other')));
});

test('by kind: how many things of a class the player has; take N of them all or nothing, copies used up first', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const {logicFindings} = await import('../public/editor/analyze.js');
  const q = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-k', title: 'k', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [{id: 'n', kind: 'number', initial: 0}, {id: 'ok', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [], zones: [],
    items: [{id: 'gear', title: 'Шестерёнка', props: {}}, {id: 'spring', title: 'Пружина', props: {}}, {id: 'mech', title: 'Механизм', props: {}},
      {id: 'g1', of: 'gear', start: {where: 'player'}}, {id: 's1', of: 'spring', start: {where: 'player'}}],
    script: {code}});
  const craft = `onStart(function () {
    spawn("gear", "player"); spawn("gear", "player");
    set("n", countOf("gear"));
    set("ok", String(takeOf("gear", 5)));
    if (countOf("gear") >= 3 && countOf("spring") >= 1) { takeOf("gear", 3); takeOf("spring", 1); spawn("mech", "player"); }
  });`;
  const st = apply(q(craft), newGame(q(craft), 'p'), {type: 'start', at: 1}).state;
  assert.equal(st.vars.n, 3);
  assert.equal(st.vars.ok, 'false'); // not enough: nothing taken
  assert.equal(st.items.g1.at, 'nowhere'); // the declared instance leaves the backpack
  assert.ok(!Object.keys(st.items).some(id => id.startsWith('gear#'))); // the copies are used up
  assert.equal(st.items.s1.at, 'nowhere');
  assert.ok(Object.entries(st.items).some(([id, v]) => id.startsWith('mech#') && v.at === 'player'));
  const codes = c => logicFindings(q(c), c).map(f => f.code);
  assert.ok(codes('onStart(function () { set("n", countOf("g1")); });').includes('an.no-class'));
  assert.ok(!codes('onStart(function () { set("n", countOf("gear")); });').includes('an.no-class'));
});

test('interface sounds: the scenario names one, the engine passes it to the phone; an unknown one is an error', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const {logicFindings} = await import('../public/editor/analyze.js');
  const {SOUNDS, UI_SOUNDS} = await import('../public/engine/sounds.js');
  const {existsSync} = await import('node:fs');
  assert.equal(SOUNDS.length, 100);
  for (const n of Object.values(UI_SOUNDS)) assert.ok(SOUNDS.includes(n) && existsSync(new URL(`../public/assets/sounds/${n}.mp3`, import.meta.url)), n);
  const q = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-s', title: 's', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [], participants: [], nodes: [], edges: [], items: [], script: {code}});
  const code = 'onStart(function () { sound("bong_001"); });';
  const r = apply(q(code), newGame(q(code), 'p'), {type: 'start', at: 1});
  assert.ok(r.notes.some(n => n.type === 'sound' && n.node === 'bong_001'));
  assert.ok(logicFindings(q(''), 'onStart(function () { sound("bang"); });').some(f => f.code === 'an.no-sound'));
});

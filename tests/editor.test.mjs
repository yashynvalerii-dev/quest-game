// The block editor's pure parts (public/editor/blocks.js): toolbox, dropdown choices, events ↔ game API.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {toolbox, stepChoices, varChoices, EVENT_BLOCKS} = await import('../public/editor/blocks.js');
const {SCRIPT_EVENTS} = await import('../public/engine/script.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {hasKey} = await import('../public/i18n.js');

test('every event block is a handler of the game API; every game block has its texts', () => {
  for (const [type, ev] of Object.entries(EVENT_BLOCKS)) {
    assert.ok(ev.api in SCRIPT_EVENTS, type);
    assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  }
  const game = toolbox().contents.find(c => c.name === 'Игра').contents.map(b => b.type);
  for (const type of game) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  assert.equal(toolbox().contents.filter(c => c.kind === 'category').length, 20); // + «Команда» (stage 5a), «Таблицы» (П2), «Мини-игры» (D-024)
  const chars = toolbox().contents.find(c => c.name === 'Персонажи и команды').contents.map(b => b.type);
  for (const type of chars) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const zones = toolbox().contents.find(c => c.name === 'Зоны и время').contents.map(b => b.type);
  for (const type of zones) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const asks = toolbox().contents.find(c => c.name === 'Вопросы').contents.map(b => b.type);
  for (const type of asks) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const acts = toolbox().contents.find(c => c.name === 'Активности').contents.map(b => b.type);
  for (const type of acts) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const fogb = toolbox().contents.find(c => c.name === 'Туман и карта').contents.map(b => b.type);
  for (const type of [...fogb, 'qg_zone_on', 'qg_zone_off', 'qg_zone_show', 'qg_zone_hide']) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const hudb = toolbox().contents.find(c => c.name === 'Панель игрока').contents.map(b => b.type);
  for (const type of hudb) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const items = toolbox().contents.find(c => c.name === 'Предметы').contents.map(b => b.type);
  for (const type of items) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
});

test('dropdowns: steps and game variables of the quest', () => {
  const q = demoQuest({south: 1, west: 2, north: 1.01, east: 2.01});
  const steps = stepChoices(q);
  assert.ok(steps.some(([label, id]) => id === 't1' && label.includes('(t1)')));
  assert.deepEqual(varChoices(q), [['path', 'path'], ['trust', 'trust']]);
  assert.deepEqual(stepChoices({}), []);
});

test('emoji pictures: an icon maps to its Fluent Emoji file, which exists; a quest lists the pictures it needs', async () => {
  const {emojiUrl, questEmoji} = await import('../public/ui/emoji.js');
  const {existsSync} = await import('node:fs');
  for (const e of ['📦', '🗝️', '🗝', '🧙', '❤️', '⚙️']) {
    const url = emojiUrl(e);
    assert.ok(url, e);
    assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), url);
  }
  assert.equal(emojiUrl('A'), null);
  const urls = questEmoji({items: [{icon: '🗝️'}], characters: [{icon: '🧙'}], hud: [{icon: '❤️'}], script: {code: 'setItemIcon("x", "⚙️");'}});
  assert.equal(urls.length, 4);
});

test('ids are values (П1): every slot has a default choice in the toolbox; old saved fields move into the slots', async () => {
  const {SLOTS, migrateSlots, toolbox} = await import('../public/editor/blocks.js');
  const text = JSON.stringify(toolbox());
  for (const type of ['qg_set_prop', 'qg_spawn', 'qg_in_zone', 'qg_navigate', 'qg_count_of']) assert.ok(text.includes(type), type);
  assert.match(text, /"type":"qg_set_prop","inputs":\{"PROP":\{"shadow":\{"type":"text"/);
  assert.ok(SLOTS.qg_spawn.TPL && SLOTS.qg_spawn.WHERE);
  const old = {blocks: {blocks: [{type: 'qg_on_start', inputs: {DO: {block: {type: 'qg_set_prop', fields: {PROP: 'weight'}, inputs: {VALUE: {block: {type: 'math_number', fields: {NUM: 1}}}},
    next: {block: {type: 'qg_spawn_do', fields: {TPL: 'gear', WHERE: 'zone1'}}}}}}}]}};
  const s = migrateSlots(old).blocks.blocks[0].inputs.DO.block;
  assert.deepEqual(s.inputs.PROP, {shadow: {type: 'text', fields: {TEXT: 'weight'}}});
  assert.deepEqual(s.next.block.inputs.TPL, {shadow: {type: 'qg_pick_cls', fields: {V: 'gear'}}});
  assert.equal(s.next.block.fields.TPL, undefined);
});

test('queries to the world and the journal (П1): items in a place / of a class, property names, all zones, log', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-p1', title: 'p', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [{id: 'out', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [],
    zones: [{id: 'z1', title: 'z', place: {kind: 'circle', lat: 50, lon: 10, radiusM: 10, playerRadiusM: 5, exitBufferPct: 15}}],
    items: [{id: 'gear', title: 'Шестерёнка', props: {weight: 200, price: 10}}, {id: 'g1', of: 'gear', start: {where: 'step', step: 'z1'}}],
    script: {code: `onStart(function () {
      var c = spawn("gear", "player");
      var props = [["weight", 300], ["condition", 75]];
      for (var i = 0; i < props.length; i++) setProp(c, props[i][0], props[i][1]);
      set("out", [itemsIn("z1").join(","), itemsOf("gear").length, propNames(c).join(","), prop(c, "condition"), zones().join(",")].join("|"));
      log("готово");
    });`}};
  const r = apply(q, newGame(q, 'p'), {type: 'start', at: 1});
  assert.equal(r.state.vars.out, 'g1|2|weight,price,condition|75|z1');
  assert.ok(r.notes.some(n => n.type === 'log' && n.message === 'готово'));
});

test('П2: code variables remember between events; tables «ключ → значение»; properties of zones, characters, activities', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const {validateQuest} = await import('../public/quest/format.js');
  const zone = {kind: 'circle', lat: 50, lon: 10, radiusM: 10, playerRadiusM: 5, exitBufferPct: 15};
  const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-p2', title: 'p', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [{id: 'out', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [], items: [],
    activities: [{id: 'main', title: 'Главная', props: {stage: 1}}],
    zones: [{id: 'z1', title: 'Подвал', place: zone, props: {danger: 3}}],
    characters: [{id: 'm', title: 'Жмот', place: {...zone, lat: 50.01}, props: {friend: 0}}],
    script: {code: `var visits = 0, prices;
      onStart(function () { prices = __qgPairs([["аптечка", 10], ["патрон", 2]]); __qgSet(prices, "бинт", 3); });
      onEnter("z1", function () {
        visits = visits + 1;
        setProp("z1", "danger", prop("z1", "danger") + 1); setProp("m", "friend", 5); setProp("main", "stage", 2);
        set("out", [visits, __qgGet(prices, "бинт"), __qgGet(prices, "нет"), Object.keys(prices).length, prop("z1", "danger"), prop("m", "friend"), prop("main", "stage"), propNames("z1").join(",")].join("|"));
      });`}};
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code), []);
  let st = apply(q, newGame(q, 'p'), {type: 'start', at: 1}).state;
  for (const at of [2000, 5000, 8000]) st = apply(q, st, {type: 'gps', lat: 50, lon: 10, accuracy: 3, at}).state;
  assert.equal(st.vars.out, '1|3||3|4|5|2|danger');
  assert.deepEqual(st.mem.prices, {'аптечка': 10, 'патрон': 2, 'бинт': 3});
  assert.equal(st.mem.visits, 1);
  const bad = {...q, zones: [{...q.zones[0], props: {'не латиница': 1}}]};
  assert.ok(validateQuest(bad).issues.some(i => i.code === 'item.props'));
});

test('П3: signals — one part tells, another listens with the data; the analyzer pairs senders and listeners; code mode is valid', async () => {
  const {newGame, apply} = await import('../public/engine/game.js');
  const {logicFindings} = await import('../public/editor/analyze.js');
  const {validateQuest} = await import('../public/quest/format.js');
  const q = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-p3', title: 'p', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [{id: 'out', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [], items: [], script: {mode: 'code', code}});
  const code = 'onStart(function () { signal("alarm", {level: 3}); });\nonSignal("alarm", function (data) { set("out", "level " + data.level); });';
  const r = apply(q(code), newGame(q(code), 'p'), {type: 'start', at: 1});
  assert.equal(r.state.vars.out, 'level 3');
  assert.ok(r.notes.some(n => n.type === 'signal' && n.node === 'alarm'));
  const codes = c => logicFindings(q(c), c).map(f => f.code);
  assert.ok(codes('onStart(function () { signal("x"); });').includes('an.signal-unheard'));
  assert.ok(codes('onSignal("y", function () {});').includes('an.signal-never-sent'));
  assert.deepEqual(codes(code).filter(c => c !== "an.var-never-read"), []); // a paired signal: no remarks about it
  assert.ok(!codes('onPing("danger", function () {});').includes('an.no-step'));
  assert.ok(!validateQuest(q(code)).issues.some(i => i.code === 'quest.script'));
  assert.ok(validateQuest({...q(code), script: {mode: 'magic', code}}).issues.some(i => i.code === 'quest.script'));
});

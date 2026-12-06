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
  assert.equal(toolbox().contents.filter(c => c.kind === 'category').length, 18); // + «Команда» (stage 5a)
  const chars = toolbox().contents.find(c => c.name === 'Персонажи и команды').contents.map(b => b.type);
  for (const type of chars) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const zones = toolbox().contents.find(c => c.name === 'Зоны и время').contents.map(b => b.type);
  for (const type of zones) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const asks = toolbox().contents.find(c => c.name === 'Вопросы').contents.map(b => b.type);
  for (const type of asks) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const acts = toolbox().contents.find(c => c.name === 'Активности').contents.map(b => b.type);
  for (const type of acts) assert.ok(hasKey(`blk.${type}`) && hasKey(`blk.${type}.tip`), type);
  const fogb = toolbox().contents.find(c => c.name === 'Туман войны').contents.map(b => b.type);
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

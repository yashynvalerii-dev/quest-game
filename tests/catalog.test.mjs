// «📚 Каталог сценариев» (owner 2026-12-30): the manifest of the open scenario repository → cards, filters, «у вас есть».
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanCatalog, filterCatalog, mineState} from '../public/catalog.js';

const raw = {format: 'quest-game/catalog', version: 1, items: [
  {slug: 'echo', title: 'Эхо периметра', icon: '📡', description: 'маяк и детектор', section: 'quest', area: 'Аэродром Brand', status: 'field', version: '0.2.0', updated: '2026-12-27', questId: 'q-echo', questTitle: 'Эхо v0.2.0', file: 'items/echo/quest.json'},
  {slug: 'wn', title: 'Что нового', icon: '🆕', section: 'demo', area: 'Аэродром Brand', status: 'lab', version: '0.99.29', updated: '2026-12-30', questId: 'q-wn', questTitle: 'Что нового', file: 'items/wn/quest.json'},
  {slug: 'bad slug', file: 'items/x/quest.json'}, {slug: 'evil', file: '../../secrets'}, null]};

test('the catalog is cleaned and the newest comes first', () => {
  const items = cleanCatalog(raw);
  assert.deepEqual(items.map(i => i.slug), ['wn', 'echo']);
  assert.equal(items[1].status, 'field');
  assert.deepEqual(cleanCatalog(null), []);
});

test('search, section and area filter the cards', () => {
  const items = cleanCatalog(raw);
  assert.deepEqual(filterCatalog(items, {query: 'детектор'}).map(i => i.slug), ['echo']);
  assert.deepEqual(filterCatalog(items, {section: 'demo'}).map(i => i.slug), ['wn']);
  assert.equal(filterCatalog(items, {area: 'Forst Zinna'}).length, 0);
});

test('against the organizer’s quests: new, have, a newer version', () => {
  const [wn, echo] = cleanCatalog(raw);
  assert.equal(mineState(wn, []), 'new');
  assert.equal(mineState(echo, [{id: 'q-echo', title: 'Эхо v0.2.0'}]), 'have');
  assert.equal(mineState(echo, [{id: 'q-echo', title: 'Эхо v0.1.0'}]), 'update');
});

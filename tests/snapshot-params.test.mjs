// The report «Для сценариста» shows every saved parameter (QA 2026-12-09: the activity's customer, reward, time limit,
// repeat, abandon were missing): straight from the model, absent fields with their defaults, false and 0 as such;
// coordinates only in the world report.
import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotText, paramsText} from '../public/editor/snapshot.js';

const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'Q', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [{id: 'coins', kind: 'number', initial: 0}], participants: [],
  activities: [{id: 'a2', title: 'Поиск шестерёнок', start: 't2', launch: 'block', customer: 'npc', reward: '80 монет', timeLimit: 600,
    repeat: true, abandon: true, abandonText: 'Репутация −5', newField: 7}, {id: 'a3', title: 'Без настроек', start: 't3', abandon: false}],
  nodes: [{id: 't2', type: 'task', activity: 'a2', title: 't', text: 'x', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'script'}]}},
    {id: 't3', type: 'task', activity: 'a3', title: 't3', text: 'y', revision: 1, place: {kind: 'circle', lat: 50.1234567, lon: 10.7654321, radiusM: 0, playerRadiusM: 10, exitBufferPct: 15}}],
  edges: [], zones: [], items: [], characters: [{id: 'npc', title: 'Механик', place: {kind: 'circle', lat: 50, lon: 10, radiusM: 20}}], script: {code: ''}};

test('every activity field is in the report, unknown new fields too; false and 0 are kept; absent ones show the default', () => {
  const text = paramsText(quest).join('\n');
  for (const s of ['"customer":"npc"', '"reward":"80 монет"', '"timeLimit":600', '"repeat":true', '"abandon":true', '"abandonText":"Репутация −5"', '"newField":7', '"launch":"block"'])
    assert.ok(text.includes(s), s);
  const a3 = text.split('\n').find(l => l.includes('"id":"a3"'));
  assert.match(a3, /"abandon":false/);
  assert.match(a3, /не задано: .*launch → auto/);
  assert.doesNotMatch(a3, /abandon → /, 'set to false is not «not set»');
  assert.match(text, /"radiusM":0/);
});

test('no coordinates in the plain report; the world report keeps them', () => {
  const plain = snapshotText({quest, stacks: null, code: ''});
  assert.doesNotMatch(plain, /50\.1234567|10\.7654321/);
  assert.match(plain, /"центр":"скрыт"/);
  const world = snapshotText({quest, stacks: null, code: '', world: true});
  assert.match(world, /50\.1234567/);
});

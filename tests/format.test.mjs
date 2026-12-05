// Quest format v2 and validator (public/quest/format.js). Older formats are not read (owner 2026-11-19).
// Examples follow docs/SCENARIO_FORMAT.md §3.1 and SCENARIO_FORMAT_V2.md; coordinates are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const F = await import('../public/quest/format.js');
const {hasKey, issueText} = await import('../public/i18n.js');

const clone = v => structuredClone(v);
const codes = r => r.issues.map(i => i.code);
const errors = r => r.issues.filter(i => i.level === 'error').map(i => i.code);

// docs/SCENARIO_FORMAT.md §3.1 — the G1 two-task quest, in format v2.
const G1 = {
  format: 'quest-game/scenario', formatVersion: 2, settings: {scoring: 'none', mode: 'event', contact: 'Telegram @org'}, vars: [],
  id: 'demo-g1', title: 'Прогулка', status: 'active',
  participants: [{code: 'K7M3QX'}, {code: 'P4W9TR'}],
  start: 't1',
  nodes: [
    {id: 't1', type: 'task', title: 'Старт у фонтана', text: 'Найдите фонтан на площади.', revision: 1,
      place: {kind: 'circle', lat: 50.10000, lon: 11.00000, radiusM: 30, playerRadiusM: 30, exitBufferPct: 15},
      show: {mode: 'map-point'}, checks: {need: 'all', list: [{kind: 'gps', confirm: 'Отметиться'}]}},
    {id: 't2', type: 'task', title: 'Старый дуб', text: 'Идите к самому старому дереву парка.', revision: 1,
      place: {kind: 'circle', lat: 50.10150, lon: 11.00200, radiusM: 15, playerRadiusM: 30, exitBufferPct: 15},
      show: {mode: 'distance'}, checks: {need: 'all', list: [{kind: 'gps', confirm: 'Я у дуба'}]}},
    {id: 'end', type: 'finish', text: 'Квест пройден!'},
  ],
  edges: [{from: 't1', to: 't2'}, {from: 't2', to: 'end'}],
};
test('the G1 example is valid; an active quest needs the organizer contact; old formats are not read', () => {
  const r = F.validateQuest(G1);
  assert.deepEqual(r.issues, []);
  assert.equal(r.ok, true);
  const noContact = clone(G1); noContact.settings.contact = '';
  assert.deepEqual(errors(F.validateQuest(noContact)), ['settings.contact-missing']);
  assert.deepEqual(codes(F.validateQuest({...clone(G1), formatVersion: 1})), ['quest.format-version']);
  assert.equal(F.toV2({...clone(G1), formatVersion: 1}), null);
  const up = F.toV2(G1);
  assert.deepEqual(up.activities, [{id: 'main', title: 'Основная', start: 't1'}]);
  assert.ok(up.nodes.every(n => n.activity === 'main'));
  assert.deepEqual(F.toV2(up), up);
});

test('newTask + newQuest build a quest that validates once filled in', () => {
  const q = F.newQuest('q1', 'Тест');
  assert.deepEqual(errors(F.validateQuest(q)), []); // Free Play: a world without tasks is not an error
  const t = F.newTask('t1', {lat: 50.1, lon: 11});
  t.title = 'Точка'; t.text = 'Идите сюда.';
  q.nodes.unshift(t, {id: 'end', type: 'finish', text: 'Квест пройден!'}); q.start = 't1'; q.edges.push({from: 't1', to: 'end'});
  assert.deepEqual(F.validateQuest(q), {ok: true, issues: [{level: 'warning', code: 'settings.contact-missing'}]});
  q.settings.contact = '+49 000';
  assert.deepEqual(F.validateQuest(q), {ok: true, issues: []});
  assert.equal(t.place.radiusM, 30);
  assert.equal(t.place.playerRadiusM, 30);
  assert.equal(t.place.exitBufferPct, 15);
});

test('never throws on garbage', () => {
  for (const bad of [null, 1, 'x', [], {}, {format: 'quest-game/scenario'}, {...G1, nodes: [null, 5]}, {...G1, edges: [null]}]) {
    const r = F.validateQuest(bad);
    assert.equal(r.ok, false);
  }
});

test('an outdated format version is recognized, not read', () => {
  const r = F.validateQuest({...clone(G1), formatVersion: 0});
  assert.deepEqual(codes(r), ['quest.format-version']);
  assert.deepEqual(r.issues[0].params, {found: 0, expected: 2});
});

test('Free Play: finish unreachable, dead end and loop without exit are warnings, not errors', () => {
  const warns = r => r.issues.filter(i => i.level === 'warning').map(i => i.code);
  const noFinishEdge = clone(G1); noFinishEdge.edges = [{from: 't1', to: 't2'}];
  let r = F.validateQuest(noFinishEdge);
  assert.deepEqual(errors(r), []);
  assert.ok(warns(r).includes('quest.finish-unreachable'));
  assert.ok(warns(r).includes('node.dead-end'));

  const loop = clone(G1); loop.edges = [{from: 't1', to: 't2'}, {from: 't2', to: 't1'}];
  r = F.validateQuest(loop);
  assert.ok(warns(r).includes('node.no-way-to-finish'));
  // an empty world — no start, no tasks, no finish — is fine
  const empty = {...clone(G1), start: undefined, nodes: [], edges: []};
  assert.deepEqual(errors(F.validateQuest(empty)), []);
});

test('an orphan task is a warning; two plain exits from a task are an error', () => {
  const orphan = clone(G1);
  orphan.nodes.splice(2, 0, {...clone(G1.nodes[0]), id: 't9'});
  orphan.edges.push({from: 't9', to: 'end'});
  const r = F.validateQuest(orphan);
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, [{level: 'warning', code: 'node.unreachable', node: 't9'}]);

  const fork = clone(G1); fork.edges.push({from: 't1', to: 'end'});
  assert.deepEqual(errors(F.validateQuest(fork)), ['node.ambiguous-exits']);
});

test('things the format names but this engine cannot play are reported, not ignored', () => {
  const q = clone(G1);
  q.nodes[0].who = {role: 'captain'};
  q.nodes[0].show = {mode: 'search-area'};
  q.nodes[1].checks.list.push({kind: 'review'});
  q.edges[0].when = {review: 'accepted'};
  assert.deepEqual(errors(F.validateQuest(q)).sort(), [
    'checks.kind-unsupported', 'edge.condition-unsupported', 'show.mode-unsupported', 'task.who-unsupported']);
});

test('v2 bricks: checks, points, hints, eggs, reserve tasks, choice, parallel, conditions, flags', () => {
  const q = clone(G1);
  q.settings.scoring = 'timed';
  q.vars = [{id: 'trust', kind: 'counter', initial: 0}];
  Object.assign(q.nodes[1], {
    checks: {need: 'any', list: [{kind: 'gps', confirm: 'Тут'}, {kind: 'code', value: 'Eiche 7'}, {kind: 'answer', values: ['7'], attempts: 3}]},
    points: {base: 10, norm: '15m', late: -1, min: 3},
    hints: [{when: {idle: '5m'}, text: 'Ищите табличку'}, {cost: 5, text: 'Ответ: 7'}],
  });
  q.nodes.splice(2, 0,
    {id: 'egg', type: 'task', title: 'Тайник', text: 'Нашли!', revision: 1, hidden: true, place: clone(G1.nodes[0].place), show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'gps', confirm: 'Взять'}]}},
    {id: 'r1', type: 'task', title: 'Запас', text: 'Запасное.', revision: 1, reserve: true, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'code', value: 'A1'}]}});
  q.edges = [{from: 't1', to: 't2'}, {from: 't2', to: 'end', when: {counter: 'trust', '>=': 0}, do: {add: {trust: 1}}}, {from: 't2', to: 'end'}];
  assert.deepEqual(F.validateQuest(q).issues, []);

  const bad = clone(q);
  bad.nodes[1].checks = {need: 5, list: [{kind: 'code', value: ''}, {kind: 'answer', values: []}, {kind: 'answer', values: ['x']}]};
  bad.nodes[1].hints = [{text: ''}];
  bad.nodes[3].hidden = true; // reserve and hidden at once
  bad.edges[1].when = {flag: 'nope'};
  assert.deepEqual(errors(F.validateQuest(bad)).sort(), ['checks.answer-values', 'checks.code-value', 'checks.duplicate',
    'checks.need', 'hints.text', 'task.hidden-reserve', 'var.unknown']);

  const graph = clone(G1);
  graph.nodes.splice(2, 0, {id: 'c1', type: 'choice', options: ['end', 'p1']},
    {id: 'p1', type: 'parallel', tasks: ['t2', 'x'], need: 1});
  graph.edges = [{from: 't1', to: 'c1'}, {from: 'p1', to: 'end'}];
  assert.deepEqual(errors(F.validateQuest(graph)), ['parallel.tasks']);
  const none = clone(G1); none.nodes[0].checks.list = [];
  assert.deepEqual(errors(F.validateQuest(none)), ['checks.none']);
});

test('places: coordinates, radius limits and a GPS warning for tiny zones', () => {
  const q = clone(G1);
  q.nodes[0].place.lat = 91;
  q.nodes[1].place.radiusM = 0;
  assert.deepEqual(errors(F.validateQuest(q)).sort(), ['place.coordinates', 'place.radius']);

  const tiny = clone(G1);
  tiny.nodes[1].place.radiusM = 3; tiny.nodes[1].place.playerRadiusM = 2;
  const r = F.validateQuest(tiny);
  assert.equal(r.ok, true);
  assert.deepEqual(codes(r), ['place.radius-small']);
});

test('participant codes: format and duplicates; active quest without codes warns', () => {
  const q = clone(G1);
  q.participants = [{code: 'K7M3QX'}, {code: 'K7M3QX'}, {code: 'OIL123'}];
  assert.deepEqual(errors(F.validateQuest(q)).sort(), ['participants.code', 'participants.duplicate']);
  const empty = clone(G1); empty.participants = [];
  assert.deepEqual(codes(F.validateQuest(empty)), ['participants.none']);
});

test('generated codes: 6 symbols, no look-alikes, unique, avoid existing ones', () => {
  const list = F.generateCodes(300, ['K7M3QX']);
  assert.equal(list.length, 300);
  assert.equal(new Set(list).size, 300);
  for (const c of list) {
    assert.ok(F.isCode(c), c);
    assert.doesNotMatch(c, /[01ILO]/);
  }
  assert.ok(!list.includes('K7M3QX'));
  assert.throws(() => F.generateCodes(0));
  assert.throws(() => F.generateCodes(F.LIMITS.participants + 1));
});

test('code generator skips rejected bytes (no bias, no endless loop)', () => {
  // A byte source with a rejected value (255) mixed in: the generator must skip it and still finish.
  let n = 0;
  const bytes = size => Uint8Array.from({length: size}, () => (n++ % 32 === 31 ? 255 : n % 31));
  const [code] = F.generateCodes(1, [], bytes);
  assert.ok(F.isCode(code));
});

test('normalizeCode accepts what people type', () => {
  assert.equal(F.normalizeCode(' k7m-3qx '), 'K7M3QX');
  assert.ok(F.isCode(F.normalizeCode('k7m 3qx')));
});

test('every issue code the validator can emit has a Russian text', () => {
  const source = readFileSync(new URL('../public/quest/format.js', import.meta.url), 'utf8');
  const emitted = new Set([...source.matchAll(/\b(?:err|warn)\('([a-z0-9.-]+)'/g)].map(m => m[1]));
  assert.ok(emitted.size > 25);
  for (const code of emitted) assert.ok(hasKey(`issue.${code}`, 'ru'), `missing issue.${code}`);
});

test('issue texts fill in their named parameters', () => {
  const r = F.validateQuest({...clone(G1), formatVersion: 7});
  assert.equal(issueText(r.issues[0]), 'Квест сделан в старом формате (версия 7, нужна 2). Пока игра в разработке, старые форматы не поддерживаются — удалите квест и создайте заново.');
});

test('import: a pasted text is recognised as quest, Node-RED export, unknown or broken', async () => {
  const {readScenario} = await import('../public/import.js');
  const {newQuest} = await import('../public/quest/format.js');
  assert.equal(readScenario(JSON.stringify(newQuest('imp-1', 'Импорт'))).kind, 'quest');
  assert.equal(readScenario('[{"id":"a1","type":"qg-task","wires":[]}]').kind, 'node-red');
  assert.equal(readScenario('{"format":"something-else"}').kind, 'unknown');
  assert.equal(readScenario('{oops').kind, 'broken');
  const bare = newQuest('imp-2'); bare.nodes.forEach(n => { delete n.revision; });
  assert.ok(readScenario(JSON.stringify(bare)).data.nodes.filter(n => n.type === 'task').every(n => n.revision === 1));
});

test('the engine demo quest passes the validator (engine and validator agree)', async () => {
  const {demoQuest} = await import('../public/engine/demo.js');
  const {readScenario} = await import('../public/import.js');
  const q = readScenario(JSON.stringify(demoQuest({west: 11, south: 50.97, east: 11.04, north: 50.99}))).data;
  assert.deepEqual(F.validateQuest(q).issues, []);
});

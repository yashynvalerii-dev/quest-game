// Quest format v1 and validator (public/quest/format.js). Examples follow docs/SCENARIO_FORMAT.md §3.1;
// coordinates are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const F = await import('../public/quest/format.js');
const {hasKey, issueText} = await import('../public/i18n.js');

const clone = v => structuredClone(v);
const codes = r => r.issues.map(i => i.code);
const errors = r => r.issues.filter(i => i.level === 'error').map(i => i.code);

// docs/SCENARIO_FORMAT.md §3.1 — the G1 two-task quest.
const G1 = {
  format: 'quest-game/scenario', formatVersion: 1,
  id: 'demo-g1', title: 'Прогулка', status: 'active',
  participants: [{code: 'K7M3QX'}, {code: 'P4W9TR'}],
  start: 't1',
  nodes: [
    {id: 't1', type: 'task', title: 'Старт у фонтана', text: 'Найдите фонтан на площади.', who: 'each', revision: 1,
      place: {kind: 'circle', lat: 50.10000, lon: 11.00000, radiusM: 30, playerRadiusM: 30, exitBufferPct: 15},
      show: {mode: 'map-point'}, complete: {type: 'arrive-confirm', button: 'Отметиться'}},
    {id: 't2', type: 'task', title: 'Старый дуб', text: 'Идите к самому старому дереву парка.', who: 'each', revision: 1,
      place: {kind: 'circle', lat: 50.10150, lon: 11.00200, radiusM: 15, playerRadiusM: 30, exitBufferPct: 15},
      show: {mode: 'distance'}, complete: {type: 'arrive-confirm', button: 'Я у дуба'}},
    {id: 'end', type: 'finish', text: 'Квест пройден!'},
  ],
  edges: [{from: 't1', to: 't2'}, {from: 't2', to: 'end'}],
};

test('the G1 example from the format document is valid', () => {
  const r = F.validateQuest(G1);
  assert.deepEqual(r.issues, []);
  assert.equal(r.ok, true);
});

test('newTask + newQuest build a quest that validates once filled in', () => {
  const q = F.newQuest('q1', 'Тест');
  assert.ok(errors(F.validateQuest(q)).includes('quest.no-tasks'));
  const t = F.newTask('t1', {lat: 50.1, lon: 11});
  t.title = 'Точка'; t.text = 'Идите сюда.';
  q.nodes.unshift(t); q.start = 't1'; q.edges.push({from: 't1', to: 'end'});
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
  assert.deepEqual(r.issues[0].params, {found: 0, expected: 1});
});

test('finish unreachable, dead end and loop without exit are errors', () => {
  const noFinishEdge = clone(G1); noFinishEdge.edges = [{from: 't1', to: 't2'}];
  let e = errors(F.validateQuest(noFinishEdge));
  assert.ok(e.includes('quest.finish-unreachable'));
  assert.ok(e.includes('node.dead-end'));

  const loop = clone(G1); loop.edges = [{from: 't1', to: 't2'}, {from: 't2', to: 't1'}];
  e = errors(F.validateQuest(loop));
  assert.ok(e.includes('node.no-way-to-finish'));
  assert.ok(e.includes('quest.finish-unreachable'));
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

test('things the format names but G1 cannot play are reported, not ignored', () => {
  const q = clone(G1);
  q.nodes[0].who = {role: 'captain'};
  q.nodes[0].show = {mode: 'search-area'};
  q.nodes[1].complete = {type: 'qr'};
  q.edges[0].when = {answer: 'correct'};
  assert.deepEqual(errors(F.validateQuest(q)).sort(), [
    'complete.type-unsupported', 'edge.condition-unsupported', 'show.mode-unsupported', 'task.who-unsupported']);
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
  assert.equal(issueText(r.issues[0]), 'Квест сохранён в устаревшем формате (версия 7, нужна 1). Обновите его в конструкторе.');
});

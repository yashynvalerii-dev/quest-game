// The full lab report for the scenarist (owner 2026-12-05): state of each player, Markdown, the build history,
// the read-only link helpers, and the tracker reading every kept build.
import test from 'node:test';
import {asThings} from './things.mjs';
import assert from 'node:assert/strict';
import {buildLabReport, reportMarkdown, withBuild} from '../public/lab/report.js';
import {newShareToken, SHARE_RE, shareUrl, withShared} from '../public/lab/share.js';
import {issuesFor} from '../scripts/tracker-lib.mjs';
import {newGame, apply} from '../public/engine/game.js';

const at = (lat, lon) => ({kind: 'circle', lat, lon, radiusM: 30, playerRadiusM: 10, exitBufferPct: 15});
const Q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-a', title: 'Аномалия', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'health', kind: 'number', initial: 100}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Старт', text: 'x', revision: 1, place: at(50.001, 10), checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец'}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'swamp', title: 'Болото', place: at(50, 10)}],
  items: asThings([{id: 'kit', title: 'Аптечка', props: {charge: 3}, start: {where: 'player'}}]),
  script: {code: 'onEnter("swamp", function () { timer("damage", 10); add("health", -5); });'}};

test('the report tells each player\'s whole state in places, not coordinates; Markdown has every part', () => {
  let st = newGame(Q, 'p');
  let t = Date.UTC(2026, 0, 3, 10);
  for (const ev of [{type: 'start'}, ...[1, 2, 3, 4].map(() => ({type: 'gps', lat: 50.0001, lon: 10, accuracy: 3}))]) st = apply(Q, st, {...ev, at: (t += 1000)}).state;
  const build = {at: '2026-12-05T10:00:00Z', version: 'v0.30.0', findings: [{level: 'warning', text: 'Вопрос menu …'}], markdown: '## Сборка\n- ⚠️ Вопрос menu …'};
  const r = buildLabReport({quest: Q, players: [{id: 'p1', name: 'Игрок 1', online: true, outbox: {items: []}, state: st}],
    log: [{at: t, player: 'p1', text: 'вошёл в зону «Болото»', kind: 'zone-in'}], gpsMode: 'ideal', speed: 1, now: t + 3000, build, builds: [], version: 'v0.30.0'});
  const p = r.players[0];
  assert.equal(r.v, 2);
  assert.deepEqual(p.at, ['в зоне «Болото»']);
  assert.equal(p.vars.health, 95);
  assert.deepEqual(p.timers, {damage: 6});
  assert.deepEqual(p.bag, [{id: 'kit', title: 'Аптечка', icon: '📦', template: 'kit-class', props: {charge: 3}}]);
  assert.equal(r.builds.length, 1);
  assert.doesNotMatch(JSON.stringify(r.players), /\d+\.\d{4,}/); // no coordinates
  const md = reportMarkdown(r);
  for (const part of ['# Лаборатория: Аномалия', '## Сборки', 'Вопрос menu', '## Игрок «Игрок 1»', 'Где: в зоне «Болото»', 'health = 95', 'damage: 6', 'Аптечка (kit ← kit-class) {"charge":3}', '## Журнал лаборатории', 'вошёл в зону «Болото»', '## Код сценария', 'onEnter("swamp"']) {
    assert.ok(md.includes(part), part);
  }
});

test('builds: newest first, at most 10, each once; the tracker opens an issue for every kept build', () => {
  let list = [];
  for (let i = 0; i < 12; i++) list = withBuild(list, {at: `2026-12-05T10:${String(i).padStart(2, '0')}:00Z`, findings: [{level: 'warning', kind: 'logic', text: `w${i}`}]});
  assert.equal(list.length, 10);
  assert.equal(list[0].at, '2026-12-05T10:11:00Z');
  assert.equal(withBuild(list, list[0]).length, 10);
  const docs = [{questId: 'q-a', title: 'A', report: {build: list[0], builds: list}}];
  assert.equal(issuesFor(docs, new Set()).length, 10); // the one the next run would have hidden is not lost
});

test('the scenarist\'s link: a 24-character secret, a stable address, a short list of quests', () => {
  const tk = newShareToken();
  assert.match(tk, SHARE_RE);
  assert.notEqual(tk, newShareToken());
  assert.equal(shareUrl('A'.repeat(24), 'q-a'), `https://firestore.googleapis.com/v1/projects/quest-game-city/databases/(default)/documents/shared/${'A'.repeat(24)}--q-a`);
  let l = [];
  for (let i = 0; i < 60; i++) l = withShared(l, {questId: `q${i}`});
  l = withShared(l, {questId: 'q5', title: 'again'});
  assert.equal(l.length, 50);
  assert.equal(l[0].questId, 'q5');
  assert.equal(l.filter(x => x.questId === 'q5').length, 1);
});

test('the report shows the properties of characters and zones as they are now (QA 2026-12-11: npc1.reputation)', () => {
  const q = {...Q, characters: [{id: 'npc1', title: 'Торговец', place: at(50, 10), props: {reputation: 0}}],
    script: {code: 'onStart(function () { setProp("npc1", "reputation", -5); });'}};
  let st = newGame(q, 'p');
  st = apply(q, st, {type: 'start', at: Date.UTC(2026, 0, 3, 10)}).state;
  const r = buildLabReport({quest: q, players: [{id: 'p1', name: 'Игрок 1', online: true, outbox: {items: []}, state: st}], log: [], gpsMode: 'ideal', speed: 1,
    now: Date.UTC(2026, 0, 3, 10, 1), builds: [], version: 'v'});
  assert.deepEqual(r.players[0].props, {npc1: {reputation: -5}});
  assert.ok(reportMarkdown(r).includes('Свойства объектов: npc1 {"reputation":-5}'));
});

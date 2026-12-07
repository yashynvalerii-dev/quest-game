// «Играть» = build + robot + logic check (owner «да» 2026-11-29): public/editor/analyze.js, public/engine/robot.js.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {logicFindings, buildReport, reportMarkdown} = await import('../public/editor/analyze.js');
const {explore} = await import('../public/engine/robot.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {t} = await import('../public/i18n.js');

const demo = () => demoQuest({south: 10, west: 20, north: 10.01, east: 20.015});
const codes = list => list.map(f => f.code);

test('robot: the demo quest — both finishes reached along its branches, nothing stuck, no script errors', () => {
  const r = explore(demo());
  assert.deepEqual(r.finishes.never, [], JSON.stringify(r.finishes));
  assert.deepEqual(r.stuck, []);
  assert.deepEqual(r.scriptErrors, []);
  assert.deepEqual(r.refused, [], JSON.stringify(r.refused));
  assert.deepEqual(r.steps.never, [], JSON.stringify(r.steps.never));
  assert.ok(r.states > 5 && !r.limit, r.states);
});

test('robot: a script error during play and a stuck game are found, with the path', () => {
  const q = demo();
  q.script = {code: "onDone('t1', function () { open('missing'); });"};
  q.edges = q.edges.filter(e => !(e.from === 'm1')); // the message leads nowhere now
  const r = explore(q);
  assert.ok(r.scriptErrors.some(e => /missing/.test(e.message) && e.path.length > 1), JSON.stringify(r.scriptErrors));
  assert.ok(r.stuck.length > 0);
  assert.ok(r.finishes.never.includes('endGood'));
});

test('logic: meaningless actions are named', () => {
  const q = demo();
  q.settings = {...q.settings, scoring: 'none'};
  const code = [
    "onDone('nope', function () {});",
    "onArrive('m1', function () {});",
    "onWrong('t1', function () {});",
    "onStart(function () { say(''); points(5); set('x', 1); if (random() < 0) say('a'); if (1 == 2) say('b'); open('ghost'); var y = get('ghost2'); });",
    "onStart(function () { while (true) { } });",
  ].join('\n');
  const c = codes(logicFindings(q, code));
  for (const k of ['an.no-step', 'an.arrive-no-place', 'an.say-empty', 'an.points-off', 'an.var-never-read', 'an.random-never',
    'an.const-condition', 'an.open-no-step', 'an.var-never-set', 'an.endless-loop']) assert.ok(c.includes(k), `${k} in ${c.join()}`);
});

test('build: the demo is clean; a syntax error stops the build before the robot; Markdown for the scenarist', () => {
  const q = demo();
  const ok = buildReport(q, q.script.code);
  assert.deepEqual(ok.findings.filter(f => f.level === 'error'), [], JSON.stringify(ok.findings));
  assert.ok(ok.robot && ok.ok);
  const bad = buildReport(q, 'onStart(function () {');
  assert.equal(bad.ok, false); assert.equal(bad.robot, null);
  assert.ok(codes(bad.findings).includes('an.script'));
  const md = reportMarkdown(bad, {quest: q, code: 'onStart(function () {', version: 'v0', t});
  assert.match(md, /Отчёт сборки/); assert.match(md, /Сценарий не запускается/); assert.match(md, /```js/);
  for (const f of [...ok.findings, ...bad.findings]) assert.doesNotMatch(t(f.code, f.params), /^an\.|^issue\./, f.code);
});

test('a stopped robot check is not a passed one; a finished background run is used as it is', async () => {
  const {buildReport} = await import('../public/editor/analyze.js');
  const q = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-s', title: 's', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
    vars: [], participants: [], nodes: [], edges: [], zones: [], items: [], characters: [], script: {code: ''}};
  const stopped = buildReport(q, 'onStart(function () {});', {stopped: {states: 120}});
  assert.ok(stopped.findings.some(f => f.code === 'an.robot-stopped' && f.params.states === 120));
  assert.equal(stopped.robot, null);
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.ok, false); // never a passed check — «Играть всё равно» is the player's own choice
  const fake = {states: 7, limit: false, finishes: {reached: [], never: []}, steps: {opened: [], never: []}, activities: {started: [], never: []}, stuck: [], scriptErrors: [], refused: []};
  assert.equal(buildReport(q, 'onStart(function () {});', {run: fake}).robot.states, 7);
});

// Free Play, stage 2 (owner «Согласен» 2026-12-05 22:11): activities — independent chains in the world, each with its
// own start and finishes («выполнена» / «провалена»); one ending does not stop the others or the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {explore} from '../public/engine/robot.js';
import {validateQuest, toV2} from '../public/quest/format.js';
import {buildReport} from '../public/editor/analyze.js';
import {buildLabReport, reportMarkdown} from '../public/lab/report.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const code = (id, act, value) => ({id, type: 'task', title: id, text: 'x', revision: 1, activity: act,
  checks: {need: 'all', list: [{kind: 'code', value}]}, show: {mode: 'text'}});
const world = (extra = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-a', title: 'Мир', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [], participants: [],
  activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1'}],
  nodes: [code('q1', 'quest', '1'), {id: 'qEnd', type: 'finish', text: 'Квест пройден', activity: 'quest'},
    code('r1', 'race', '2'), {id: 'rEnd', type: 'finish', text: 'Не успели', result: 'failed', activity: 'race'}],
  edges: [{from: 'q1', to: 'qEnd'}, {from: 'r1', to: 'rEnd'}], ...extra});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const submit = (node, value) => ({type: 'submit', node, kind: 'code', value});

test('a world with two activities is valid; both start with the game and run side by side', () => {
  const q = world();
  assert.deepEqual(validateQuest(q).issues, []);
  const r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual(Object.keys(r.st.active).sort(), ['q1', 'r1']);
  assert.deepEqual(r.view.activities.map(a => [a.id, a.state]), [['quest', 'running'], ['race', 'running']]);
});

test('one activity ending does not stop the other; «провалена» is not the player’s result', () => {
  const q = world();
  let r = play(q, [[0, {type: 'start'}], [1000, submit('r1', '2')]]);
  assert.deepEqual(r.view.activities.map(a => [a.id, a.state]), [['quest', 'running'], ['race', 'failed']]);
  assert.equal(r.view.activities[1].text, 'Не успели');
  assert.deepEqual(Object.keys(r.st.active), ['q1']);
  assert.equal(r.st.finished, null, 'a failed activity is not a result');
  assert.ok(r.notes.some(n => n.type === 'activity-ended' && n.node === 'race' && n.value === 'failed'));
  r = play(q, [[0, {type: 'start'}], [1000, submit('r1', '2')], [2000, submit('q1', '1')]]);
  assert.deepEqual(r.view.activities.map(a => a.state), ['done', 'failed']);
  assert.deepEqual([r.st.finished.node, r.st.finished.activity], ['qEnd', 'quest']);
  assert.equal(r.st.ended, undefined, 'the world goes on');
});

test('an activity «кубиком» waits; the robot reports that nothing starts it', () => {
  const q = world({activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1', launch: 'block'}]});
  const r = play(q, [[0, {type: 'start'}]]);
  assert.deepEqual(Object.keys(r.st.active), ['q1']);
  assert.equal(r.view.activities[1].state, 'idle');
  const run = explore(q);
  assert.deepEqual(run.activities, {started: ['quest'], never: ['race']});
  assert.deepEqual(run.stuck, []);
  const rep = buildReport(q, '');
  assert.ok(rep.findings.some(f => f.code === 'an.activity-never' && f.params.title === 'Гонка'));
});

test('the validator: steps belong to an activity, edges stay inside it, the start is its own step', () => {
  const codes = q => validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code);
  const noAct = world(); delete noAct.nodes[0].activity;
  assert.ok(codes(noAct).includes('node.activity'));
  const cross = world({edges: [{from: 'q1', to: 'rEnd'}, {from: 'r1', to: 'rEnd'}]});
  assert.ok(codes(cross).includes('edge.cross-activity'));
  const wrongStart = world({activities: [{id: 'quest', title: 'Квест', start: 'r1'}, {id: 'race', title: 'Гонка', start: 'r1'}]});
  assert.ok(codes(wrongStart).includes('activity.start'));
  const badResult = world(); badResult.nodes[1].result = 'maybe';
  assert.ok(codes(badResult).includes('finish.result'));
  const empty = world({activities: [...world().activities, {id: 'x', title: 'Пусто'}]});
  assert.deepEqual(validateQuest(empty).issues.map(i => i.code), ['activity.empty']);
});

test('a quest of the one-line days opens as a world with one activity', () => {
  const old = {...world(), activities: undefined, start: 'q1', nodes: world().nodes.slice(0, 2).map(({activity, ...n}) => n), edges: [{from: 'q1', to: 'qEnd'}]};
  delete old.activities;
  const q = toV2(old);
  assert.deepEqual(q.activities, [{id: 'main', title: 'Основная', start: 'q1'}]);
  assert.deepEqual(validateQuest(old).issues, []);
  const r = play(old, [[0, {type: 'start'}], [1000, submit('q1', '1')]]);
  assert.equal(r.st.finished.node, 'qEnd');
});

// --- 2б: blocks «начать / завершить / провалить активность», «когда завершилась активность» ---------------------
const Z = {kind: 'circle', lat: 50, lon: 10, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const walkIn = from => [0, 1, 2, 3].map(i => [from + i * 1000, {type: 'gps', lat: 50.0001, lon: 10, accuracy: 3}]);
const scripted = code => world({vars: [{id: 'log', kind: 'text', initial: ''}, {id: 'n', kind: 'number', initial: 0}],
  activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1', launch: 'block'}],
  zones: [{id: 'gate', title: 'Ворота', place: Z}], script: {code}});

test('2б: a zone starts the race; a timer fails it; onActivityEnd hears the result; the quest goes on', () => {
  const q = scripted(`
    onEnter("gate", function () { startActivity("race"); timer("race", 30); });
    onActivityStart("race", function () { add("n", 1); });
    onTimer("race", function () { if (activityState("race") === "running") failActivity("race"); });
    onActivityEnd("race", function (result) { set("log", result); });`);
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.deepEqual(r.view.activities.map(a => a.state), ['running', 'running']);
  assert.equal(r.st.vars.n, 1);
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), [40000, {type: 'tick'}]]);
  assert.deepEqual(r.view.activities.map(a => a.state), ['running', 'failed']);
  assert.equal(r.st.vars.log, 'failed');
  assert.deepEqual(Object.keys(r.st.active), ['q1'], 'the race task closed, the quest task stays');
  // a second start does nothing (no «можно повторять» yet); the robot sees the race start and end
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), [40000, {type: 'tick'}], [41000, {type: 'gps', lat: 51, lon: 10, accuracy: 3}], ...walkIn(50000)]);
  assert.equal(r.view.activities[1].state, 'failed');
  const run = explore(q);
  assert.deepEqual(run.activities.never, []);
  assert.deepEqual(run.stuck, []);
});

test('2б: finishActivity is a result; blocks name only existing activities', () => {
  const q = scripted('onActivityStart("quest", function () { finishActivity("quest"); });');
  const r = play(q, [[0, {type: 'start'}]]);
  assert.equal(r.view.activities[0].state, 'done');
  assert.deepEqual([r.st.finished.node, r.st.finished.activity], [null, 'quest']);
  assert.deepEqual(Object.keys(r.st.active), [], 'the quest task closed; the race was never started');
  const bad = scripted('onStart(function () { startActivity("nope"); }); onActivityEnd("ghost", function () {});');
  const rep = buildReport(bad, bad.script.code);
  assert.deepEqual(rep.findings.filter(f => f.code === 'an.no-activity').map(f => f.params.id).sort(), ['ghost', 'nope']);
  const run = play(bad, [[0, {type: 'start'}]]);
  assert.ok(run.notes.some(n => n.type === 'script-error' && /nope/.test(n.message)));
});

// --- 2в: own points and time, time limit, «можно повторять», the journal ----------------------------------------
const pts = (id, act, value, points) => ({...code(id, act, value), points: {base: points}});

test('2в: tasks score for their activity; points(n, activity) adds to it; activityTime counts', () => {
  const q = world({settings: {scoring: 'fixed', mode: 'self', contact: 'x'}, vars: [{id: 's', kind: 'number', initial: 0}, {id: 'sec', kind: 'number', initial: 0}],
    nodes: [pts('q1', 'quest', '1', 10), {id: 'qEnd', type: 'finish', text: 'ok', activity: 'quest'}, pts('r1', 'race', '2', 5), {id: 'rEnd', type: 'finish', text: 'ok', activity: 'race'}],
    script: {code: 'onDone("r1", function () { points(7, "race"); set("s", activityPoints("race")); set("sec", activityTime("race")); });'}});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  const r = play(q, [[0, {type: 'start'}], [1000, submit('q1', '1')], [30000, submit('r1', '2')]]);
  assert.deepEqual(r.view.activities.map(a => a.points), [10, 12]);
  assert.equal(r.st.points, 22);
  assert.deepEqual([r.st.vars.s, r.st.vars.sec], [12, 30]);
});

test('2в: a time limit fails the activity; the phone sees the time left; a repeatable one runs again and keeps the best', () => {
  const q = world({activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1', launch: 'block', timeLimit: 60, repeat: true}],
    nodes: [code('q1', 'quest', '1'), {id: 'qEnd', type: 'finish', text: 'ok', activity: 'quest'},
      code('r1', 'race', '2'), {id: 'rEnd', type: 'finish', text: 'Финиш!', activity: 'race'}],
    script: {code: 'onDone("q1", function () { startActivity("race"); });'}});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  // run 1: too slow → failed by the limit
  let r = play(q, [[0, {type: 'start'}], [1000, submit('q1', '1')], [20000, {type: 'tick'}]]);
  assert.equal(r.view.activities[1].until, 61000 + T);
  r = play(q, [[0, {type: 'start'}], [1000, submit('q1', '1')], [62000, {type: 'tick'}]]);
  assert.equal(r.view.activities[1].state, 'failed');
  assert.ok(r.st.diary.some(d => d.kind === 'timeout'));
  // run 2 (a block starts it again): done in 10 s — the best run; the step plays again
  const again = {...q, script: {code: 'onDone("q1", function () { startActivity("race"); }); onActivityEnd("race", function (x) { if (x === "failed") startActivity("race"); });'}};
  r = play(again, [[0, {type: 'start'}], [1000, submit('q1', '1')], [62000, {type: 'tick'}], [72000, submit('r1', '2')]]);
  const race = r.view.activities[1];
  assert.deepEqual([race.state, race.runs], ['done', 2]);
  assert.deepEqual(race.best, {state: 'done', points: 0, ms: 10000});
  assert.ok(validateQuest(world({activities: [{id: 'quest', title: 'Квест', start: 'q1', timeLimit: 0}, {id: 'race', title: 'Гонка', start: 'r1', repeat: 'yes'}]}))
    .issues.map(i => i.code).includes('activity.repeat'));
});

// --- 2г-1: the protocol ------------------------------------------------------------------------------------------
test('2г-1: every run is kept with its end reason, check points in order with time, score lines with reasons', () => {
  const q = world({settings: {scoring: 'fixed', mode: 'self', contact: 'x'},
    activities: [{id: 'quest', title: 'Квест', start: 'q1'}, {id: 'race', title: 'Гонка', start: 'r1', launch: 'block', timeLimit: 60, repeat: true}],
    nodes: [code('q1', 'quest', '1'), {id: 'qEnd', type: 'finish', text: 'ok', activity: 'quest'},
      pts('r1', 'race', '2', 5), pts('r2', 'race', '3', 5), {id: 'rEnd', type: 'finish', text: 'Финиш', activity: 'race'}],
    edges: [{from: 'q1', to: 'qEnd'}, {from: 'r1', to: 'r2'}, {from: 'r2', to: 'rEnd'}],
    script: {code: 'onDone("q1", function () { startActivity("race"); }); onActivityEnd("race", function (x) { if (x === "failed") startActivity("race"); }); onDone("r2", function () { points(3, "race"); });'}});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  const r = play(q, [[0, {type: 'start'}], [1000, submit('q1', '1')], [11000, submit('r1', '2')], [62000, {type: 'tick'}],
    [70000, submit('r1', '2')], [80000, submit('r2', '3')]]);
  const race = r.view.activities[1];
  assert.equal(race.runs, 2);
  assert.deepEqual(race.history.map(h => [h.n, h.state, h.reason, h.ms, h.points]), [[1, 'failed', 'timeout', 61000, 5], [2, 'done', 'finish', 18000, 13]]);
  assert.deepEqual(race.history[1].kp.map(k => [k.step, k.at - T, k.points, k.checks]), [['r1', 70000, 5, ['code']], ['r2', 80000, 5, ['code']]]);
  assert.deepEqual(race.history[1].log.map(l => [l.n, l.why]), [[5, 'task:r1'], [5, 'task:r2'], [3, 'block']]);
  assert.deepEqual(race.best, {state: 'done', points: 13, ms: 18000});
  // the lab report tells it in words: reason, check points, missed steps
  const rep = buildLabReport({quest: q, players: [{id: 'p', name: 'Аня', online: true, state: r.st}], log: [], gpsMode: 'x', speed: 1, now: T + 90000});
  const prot = rep.players[0].protocol.find(a => a.id === 'race');
  assert.deepEqual(prot.runs.map(x => [x.n, x.reason, x.time, x.missed]), [[1, 'timeout', '1:01', ['r2']], [2, 'finish', '0:18', []]]);
  assert.match(reportMarkdown(rep), /Протокол «Гонка» \(race\), заход 1: провалена \(время вышло\)/);
});

test('2г-1: a player already inside a zone when the game starts gets «вошёл в зону»', () => {
  const q = scripted('onEnter("gate", function () { startActivity("race"); });');
  const r = play(q, [[0, {type: 'start'}], ...walkIn(0)]);
  assert.equal(r.view.activities[1].state, 'running');
});

test('Free Play: «Баллы» belong to an activity — its tasks score, another activity without points does not', () => {
  const q = world({settings: {scoring: 'none', mode: 'self', contact: 'x'},
    activities: [{id: 'quest', title: 'Квест', start: 'q1', scoring: 'fixed'}, {id: 'race', title: 'Гонка', start: 'r1'}],
    nodes: [pts('q1', 'quest', '1', 10), {id: 'qEnd', type: 'finish', text: 'ok', activity: 'quest'}, pts('r1', 'race', '2', 5), {id: 'rEnd', type: 'finish', text: 'ok', activity: 'race'}]});
  const issues = validateQuest(q).issues;
  assert.deepEqual(issues.filter(i => i.level === 'error'), []);
  assert.deepEqual(issues.filter(i => i.code === 'points.ignored').map(i => i.node), ['r1']);
  const r = play(q, [[0, {type: 'start'}], [1000, submit('q1', '1')], [2000, submit('r1', '2')]]);
  assert.deepEqual(r.view.activities.map(a => a.points), [10, 0]);
  assert.equal(r.view.points, 10);
  assert.ok(validateQuest(world({activities: [{id: 'quest', title: 'Квест', start: 'q1', scoring: 'lots'}, {id: 'race', title: 'Гонка', start: 'r1'}]}))
    .issues.some(i => i.code === 'activity.scoring'));
});

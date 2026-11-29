// The scenario script: the game API in the JS-Interpreter sandbox (docs/SCENARIO_LANGUAGE.md, foundation).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {inspectScript, runScript} = await import('../public/engine/script.js');
const {newGame, apply, viewOf} = await import('../public/engine/game.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {validateQuest} = await import('../public/quest/format.js');

test('inspect: handlers are found without a game; syntax errors and actions outside handlers are reported', () => {
  const r = inspectScript("onStart(function () { say('Привет'); });\nonDone('t1', function () { add('trust', 1); });\nonOpen(function (step) {});");
  assert.equal(r.ok, true);
  assert.deepEqual(r.handlers, [{type: 'start', step: null}, {type: 'completed', step: 't1'}, {type: 'opened', step: null}]);
  const bad = inspectScript('onStart(function () { say("x" );');
  assert.equal(bad.ok, false); assert.equal(bad.error.code, 'script/syntax');
  const top = inspectScript("say('сразу')");
  assert.equal(top.ok, false); assert.match(top.error.message, /only inside/);
  assert.deepEqual(inspectScript('').handlers, []);
});

test('run: handlers act through the API; an endless loop is stopped; nothing listening → no sandbox', () => {
  const vars = {};
  const said = [];
  const api = {get: k => vars[k] ?? null, set: (k, v) => { vars[k] = v; }, add: (k, n) => { vars[k] = (vars[k] || 0) + n; },
    say: t => said.push(t), points: () => {}, open: () => {}, random: () => 0.5, now: () => 0};
  const code = "onDone('t1', function () { add('trust', 2); var bag = get('bag') || []; bag.push('🪼'); set('bag', bag); say('Вес: ' + bag.length); });";
  assert.deepEqual(runScript(code, api, [{type: 'completed', step: 't1'}]), {runs: 1});
  assert.deepEqual(vars, {trust: 2, bag: ['🪼']}); assert.deepEqual(said, ['Вес: 1']);
  assert.deepEqual(runScript(code, api, [{type: 'completed', step: 't2'}]), {runs: 0});
  const loop = runScript("onStart(function () { while (true) {} });", api, [{type: 'start', step: null}]);
  assert.equal(loop.error.code, 'script/too-long');
  const thrown = runScript("onStart(function () { null.x; });", api, [{type: 'start', step: null}]);
  assert.equal(thrown.error.code, 'script/error');
});

const T0 = Date.UTC(2026, 10, 29, 10, 0);
function withScript(code) {
  const q = demoQuest({south: 10, west: 20, north: 10.01, east: 20.015});
  q.vars = [...q.vars, {id: 'coins', kind: 'number', initial: 0}, {id: 'luck', kind: 'number', initial: 0}];
  q.script = {code};
  return q;
}

test('engine: start greeting, coins on each opened step, a random roll repeatable per game; errors go to the notes', () => {
  const q = withScript([
    "onStart(function () { say('Добро пожаловать в Каменный лес'); set('luck', random()); });",
    "onOpen(function (step) { add('coins', 1); });",
  ].join('\n'));
  assert.deepEqual(validateQuest(q).issues.filter(i => i.code === 'quest.script'), []);
  const r = apply(q, newGame(q, 'p1'), {type: 'start', at: T0});
  assert.ok(r.state.diary.some(d => d.kind === 'message' && d.text === 'Добро пожаловать в Каменный лес'));
  assert.ok(r.state.vars.coins >= 1, JSON.stringify(r.state.vars));
  assert.ok(r.state.vars.luck > 0 && r.state.vars.luck < 1);
  const again = apply(q, newGame(q, 'p1'), {type: 'start', at: T0});
  assert.equal(again.state.vars.luck, r.state.vars.luck); // same game, same luck
  assert.notEqual(apply(q, newGame(q, 'p2'), {type: 'start', at: T0}).state.vars.luck, r.state.vars.luck);
  const broken = withScript("onStart(function () { open('nope'); });");
  const b = apply(broken, newGame(broken, 'p1'), {type: 'start', at: T0});
  assert.ok(b.notes.some(n => n.type === 'script-error' && /nope/.test(n.message)));
  assert.ok(viewOf(broken, b.state).started); // the game goes on
});

test('validator: script shape', () => {
  const q = withScript('x');
  q.script = {code: 5};
  assert.ok(validateQuest(q).issues.some(i => i.code === 'quest.script'));
});

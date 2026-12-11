// The code editor's hints (owner 2026-12-11): the whole game API with its block's code and tooltip, ids of the
// quest's objects inside strings, findings placed in the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {signatureOf, snippetOf, apiOptions, idOptions, diagnosticsOf} from '../public/editor/code-assist.js';
import {API_REFERENCE} from '../public/editor/api-reference.js';
import {SCRIPT_ACTIONS, SCRIPT_EVENTS} from '../public/engine/script.js';

test('every function of the game API is offered, with a signature and a description', () => {
  const opts = apiOptions(API_REFERENCE, k => k);
  const names = new Set(opts.map(o => o.label));
  for (const n of [...SCRIPT_ACTIONS, ...Object.keys(SCRIPT_EVENTS)]) assert.ok(names.has(n), n);
  const give = opts.find(o => o.label === 'give');
  assert.match(give.info, /^give\(item\)/);
  assert.equal(give.template, 'give(${item})');
  assert.equal(opts.find(o => o.label === 'onGet').type, 'keyword');
});

test('signatures and snippets: only the call; an event gets a body with the cursor inside', () => {
  assert.equal(signatureOf('activityState(‹ACT›) === "‹STATE›"'), 'activityState(act)');
  assert.equal(signatureOf('setProgress(‹STEP›, ‹LABEL›, ‹N›, ‹OF›);'), 'setProgress(step, label, n, of)');
  const ev = snippetOf({name: 'onStart', kind: 'event', code: 'onStart(function (step) { … });'});
  assert.equal(ev, 'onStart(function (step) {\n\t${}\n});');
});

test('ids inside strings: every kind of object with its title', () => {
  const q = {zones: [{id: 'dump', title: 'Свалка'}], characters: [{id: 'npc', title: 'Торговец', commands: [{id: 'buy', title: 'Купить'}]}],
    items: [{id: 'scrap', title: 'Металлолом'}, {id: 's1', of: 'scrap'}], activities: [{id: 'a1', title: 'Сбор'}],
    nodes: [{id: 't1', type: 'task', title: 'Принеси'}, {id: 'f1', type: 'finish', text: 'Готово'}], vars: [{id: 'coins', kind: 'number'}], hud: [{id: 'h1', title: 'Монеты'}]};
  const o = idOptions(q, k => k);
  const by = id => o.find(x => x.label === id)?.detail;
  assert.equal(by('dump'), 'cm.id.zone · Свалка');
  assert.equal(by('s1'), 'cm.id.item · Металлолом');
  assert.equal(by('npc>buy'), 'cm.id.command · Торговец: Купить');
  for (const id of ['npc', 'scrap', 'a1', 't1', 'f1', 'coins', 'h1']) assert.ok(by(id), id);
});

test('findings are placed: a syntax error at its line, a finding at the quoted id', () => {
  const code = 'onGet("scrap", function () {\n  completeTask("t9");\n});';
  const d = diagnosticsOf(code, {syntax: {line: 2, message: 'x'}, findings: [{level: 'error', text: 'нет задания t9', params: {step: 't9'}}]},
    n => (n === 2 ? {from: 29, to: 50} : null));
  assert.deepEqual(d[0], {from: 29, to: 50, severity: 'error', message: 'x'});
  assert.equal(code.slice(d[1].from, d[1].to), '"t9"');
  assert.equal(d[1].severity, 'error');
});

test('context-aware ids: each parameter offers only what it takes', async () => {
  const {callContext, paramKinds, isFreeParam} = await import('../public/editor/code-assist.js');
  assert.deepEqual(callContext('onEnter('), {name: 'onEnter', index: 0});
  assert.deepEqual(callContext('x = 1;\nmoveTo("npc1", '), {name: 'moveTo', index: 1});
  assert.deepEqual(callContext('if (taskOpen("t1") && countOf('), {name: 'countOf', index: 0});
  assert.deepEqual(callContext('say(get("a") + ", " + itemTitle('), {name: 'itemTitle', index: 0});
  assert.equal(callContext('var a = '), null);
  assert.deepEqual(paramKinds('onEnter', 0), ['zone']);
  assert.deepEqual(paramKinds('startActivity', 0), ['activity']);
  assert.ok(paramKinds('completeTask', 0).includes('task'));
  assert.deepEqual(paramKinds('countOf', 0), ['class']);
  assert.deepEqual(paramKinds('get', 0), ['var']);
  assert.ok(isFreeParam('timer', 0), 'a timer name is free');
  assert.equal(paramKinds('nosuch', 0), null);
  const q = {zones: [{id: 'zone1', title: 'Свалка'}], activities: [{id: 'a1', title: 'Сбор'}], items: [{id: 'class1', title: 'Металлолом'}],
    vars: [{id: 'coins', kind: 'number'}], characters: [{id: 'npc1', title: 'Торговец', props: {reputation: 0}, commands: [{id: 'buy', title: 'Купить'}]}]};
  assert.deepEqual(idOptions(q, k => k, ['zone']).map(o => o.label), ['zone1']);
  assert.deepEqual(idOptions(q, k => k, ['cmd']).map(o => o.label), ['buy']);
  assert.deepEqual(idOptions(q, k => k, ['prop']).map(o => o.label), ['reputation']);
  assert.ok(idOptions(q, k => k, paramKinds('moveTo', 1)).some(o => o.label === 'player'));
});

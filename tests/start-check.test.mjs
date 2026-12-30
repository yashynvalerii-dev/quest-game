// Scenarist's letter 2026-12-17: Forst Zinna imported with 0 errors, then its start ran out of the step budget on the
// phone — an empty screen. «Проверить квест» now tries the start itself, robot or not, and names the limit and event.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReport} from '../public/editor/analyze.js';

const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-s', title: 'Старт', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'a', text: 'x', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}}, {id: 'end', type: 'finish', text: 'ok'}],
  edges: [{from: 't1', to: 'end'}]};

test('a start that runs out of the step budget is an error of the check, with the limit and the event named', () => {
  const r = buildReport(quest, 'onStart(function () { var n = 0; while (true) { n++; } });', {robot: false});
  const f = r.findings.find(x => x.code === 'an.start-error');
  assert.ok(f, JSON.stringify(r.findings));
  assert.match(f.params.message, /more than 200000 steps/);
  assert.match(f.params.message, /\(start\)/);
  assert.equal(r.ok, false);
});

test('a healthy start adds nothing', () => {
  const r = buildReport(quest, 'onStart(function () { set("a", 1); });', {robot: false});
  assert.ok(!r.findings.some(x => x.code === 'an.start-error'));
});

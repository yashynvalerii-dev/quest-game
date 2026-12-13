// D-067: tabHint(tab) — a dot on a player's tab until he opens it, one glow when it appears (not after a reload).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {hintStep, GLOW_MS, HINT_TABS} from '../public/player/hints.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-th', title: 'th', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  script: {code},
});
function run(q, events, st = null) {
  st ??= newGame(q, 'p');
  const notes = [];
  for (const [i, ev] of events.entries()) { const r = apply(q, st, {...ev, at: T + i * 1000}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}

test('tabHint("map") leaves the hint until the tab is opened', () => {
  const q = quest('onStart(function () { tabHint("map"); });');
  let r = run(q, [{type: 'start'}]);
  assert.deepEqual(r.view.tabHints, ['map']);
  r = run(q, [{type: 'tab-seen', tab: 'map'}], r.st);
  assert.deepEqual(r.view.tabHints, []);
  assert.equal(r.st.tabHints, undefined, 'nothing left in the save');
});

test('the hint survives the save (a restarted phone keeps the dot)', () => {
  const q = quest('onStart(function () { tabHint("map"); tabHint("diary"); });');
  const r = run(q, [{type: 'start'}]);
  const saved = JSON.parse(JSON.stringify(r.st));
  assert.deepEqual(viewOf(q, saved).tabHints.sort(), ['diary', 'map']);
  const r2 = run(q, [{type: 'tab-seen', tab: 'diary'}], saved);
  assert.deepEqual(r2.view.tabHints, ['map'], 'opening another tab leaves this one');
});

test('an unknown tab or «Сейчас» is a script error, nothing is set', () => {
  for (const tab of ['now', 'radar']) {
    const r = run(quest(`onStart(function () { tabHint("${tab}"); });`), [{type: 'start'}]);
    assert.deepEqual(r.view.tabHints, []);
    assert.ok(r.notes.some(n => n.type === 'script-error'), tab);
  }
  assert.ok(!HINT_TABS.includes('now'));
});

test('hintStep: the save’s hints at the first paint do not glow; a new one glows once for GLOW_MS', () => {
  let s = hintStep(null, ['map'], 0);
  assert.deepEqual(s.glow, {}, 'after a reload: the dot without the glow');
  s = hintStep(s.state, ['map', 'bag'], 1000);
  assert.deepEqual(s.glow, {bag: 0});
  s = hintStep(s.state, ['map', 'bag'], 1500);
  assert.deepEqual(s.glow, {bag: 500}, 'the glow goes on where it is (the lab redraws often)');
  s = hintStep(s.state, ['map', 'bag'], 1000 + GLOW_MS);
  assert.deepEqual(s.glow, {}, 'one glow only');
  s = hintStep(s.state, ['map'], 5000);
  s = hintStep(s.state, ['map', 'bag'], 6000);
  assert.deepEqual(s.glow, {bag: 0}, 'the scenario points again later → a new glow');
});

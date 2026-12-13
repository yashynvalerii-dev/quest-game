// D-067: tabHint(tab) — a dot on a player's tab until he opens it, one glow when it appears (not after a reload).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {hintStep, badgeBreath, GLOW_MS, BREATH_MS, HINT_TABS} from '../public/player/hints.js';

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

test('styles: normal by default, urgent / quiet, Russian names; an unknown style is an error', () => {
  const q = quest('onStart(function () { tabHint("map"); tabHint("bag", "срочно"); tabHint("diary", "quiet"); });');
  const r = run(q, [{type: 'start'}]);
  assert.deepEqual(r.view.tabHintStyles, {map: 'normal', bag: 'urgent', diary: 'quiet'});
  const bad = run(quest('onStart(function () { tabHint("map", "red"); });'), [{type: 'start'}]);
  assert.deepEqual(bad.view.tabHints, []);
  assert.ok(bad.notes.some(n => n.type === 'script-error'));
});

test('the dot breathes a few seconds from its appearance, then stays still; after a reload — still', () => {
  let s = hintStep(null, ['map'], 0);
  assert.deepEqual(s.age, {}, 'loaded from the save: still');
  s = hintStep(s.state, ['map', 'bag'], 1000);
  assert.deepEqual(s.age, {bag: 0});
  s = hintStep(s.state, ['map', 'bag'], 1000 + BREATH_MS - 1);
  assert.deepEqual(s.age, {bag: BREATH_MS - 1});
  assert.deepEqual(s.glow, {});
  s = hintStep(s.state, ['map', 'bag'], 1000 + BREATH_MS);
  assert.deepEqual(s.age, {}, 'then still');
});

test('the counter breathes from its last rise only', () => {
  let b = badgeBreath(null, 1, true, 100);
  assert.equal(b.since, 100);
  b = badgeBreath(b, 1, false, 5000);
  assert.equal(b.since, 100, 'the same counter keeps its start');
  b = badgeBreath(b, 2, true, 9000);
  assert.equal(b.since, 9000, 'a new invitation — a new breath');
  assert.equal(badgeBreath(b, 0, false, 9500).since, null);
});

test('a hint set anew (a reset, a new run) is new for the screen even if the old dot was never opened', () => {
  const q = quest('onStart(function () { tabHint("map"); });');
  const a = run(q, [{type: 'start'}]);
  let s = hintStep(null, a.view.tabHints, 0, a.view.tabHintIds);
  s = hintStep(s.state, a.view.tabHints, 1000, a.view.tabHintIds);
  assert.deepEqual(s.age, {}, 'the old dot: known, still');
  const b = run(q, [{type: 'pad'}, {type: 'start'}]); // the same quest started again a second later
  assert.notDeepEqual(a.view.tabHintIds, b.view.tabHintIds);
  s = hintStep(s.state, b.view.tabHints, 2000, b.view.tabHintIds);
  assert.deepEqual(s.age, {map: 0}, 'the new game’s dot breathes');
  assert.deepEqual(s.glow, {map: 0});
});

test('the lab says when the system asks for less motion (the marks stand still)', async () => {
  const {readFileSync} = await import('node:fs');
  const lab = readFileSync(new URL('../public/lab/lab.js', import.meta.url), 'utf8');
  assert.match(lab, /prefers-reduced-motion: reduce/);
  assert.match(lab, /soundToggle\(\), motionNote\(\)/, 'next to the phone’s sound');
  const ru = readFileSync(new URL('../public/locales/ru.js', import.meta.url), 'utf8');
  assert.match(ru, /'lab\.reduced-motion': 'Система или браузер запрашивает меньше движения\. Метки вкладок показываются без анимации\.'/);
});

test('the lab test run: an empty field says what to do (not a JSON parse error)', async () => {
  const {readFileSync} = await import('node:fs');
  const lab = readFileSync(new URL('../public/lab/lab.js', import.meta.url), 'utf8');
  assert.match(lab, /if \(!area\.value\.trim\(\)\) \{ out\.append\(h\('p', \{class: 'imp-bad'\}, t\('lab\.run\.empty'\)\)\); return; \}/);
});

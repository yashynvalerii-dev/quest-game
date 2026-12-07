// Mini-games (D-024): «start with parameters → result» — the engine side; the puzzle page itself is checked in a
// browser (scripts/object-map-check.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {logicFindings} from '../public/editor/analyze.js';
import {explore} from '../public/engine/robot.js';
import {MINIGAMES, minigameUrl, cleanParams} from '../public/engine/minigames.js';

const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-m', title: 'm', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'door', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [], zones: [], items: [], characters: [], script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events, player = 'p') {
  let st = newGame(q, player); let t = T; const notes = [];
  st = apply(q, st, {type: 'start', at: t}).state;
  for (const ev of events) { const r = apply(q, st, {...ev, at: (t += 1000)}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const LAB = `onStart(function () { minigame("взлом", "net", "5x5"); });
onMinigameEnd("взлом", function (step) { set("door", step); });`;

test('a mini-game opens over the screen; its end goes to the blocks: solved / gave up', () => {
  const q = quest(LAB);
  let {view} = play(q, []);
  assert.equal(view.mini.name, 'взлом');
  assert.equal(view.mini.kind, 'net');
  assert.equal(view.mini.params, '5x5');
  assert.match(view.mini.seed, /^\d+$/);
  assert.equal(minigameUrl(view.mini), `minigame/tatham.html?puzzle=net#${encodeURIComponent(`5x5#${view.mini.seed}`)}`);
  ({view} = play(q, [{type: 'minigame-end', name: 'взлом', result: 'solved'}]));
  assert.equal(view.mini, null);
  assert.equal(play(q, [{type: 'minigame-end', name: 'взлом', result: 'solved'}]).st.vars.door, 'solved');
  assert.equal(play(q, [{type: 'minigame-end', name: 'взлом', result: 'gaveup'}]).st.vars.door, 'gaveup');
  // a stranger's end, a made-up result, a second end — refused
  const r = play(q, [{type: 'minigame-end', name: 'другая', result: 'solved'}, {type: 'minigame-end', name: 'взлом', result: 'won'}]);
  assert.equal(r.view.mini.name, 'взлом');
  assert.equal(r.st.vars.door, '');
});

test('the same game shows the same puzzle (the lab, a replay); another player — another one', () => {
  const q = quest(LAB);
  assert.equal(play(q, []).view.mini.seed, play(q, []).view.mini.seed);
  assert.notEqual(play(q, [], 'p').view.mini.seed, play(q, [], 'other').view.mini.seed);
});

test('the progress is kept; the scenario can close a mini-game; one at a time', () => {
  const q = quest(LAB);
  const {view} = play(q, [{type: 'minigame-save', name: 'взлом', save: 'SAVEFILE:41:Simon Tatham\'s Portable Puzzle Collection'}]);
  assert.equal(view.mini.save.slice(0, 9), 'SAVEFILE:');
  assert.equal(play(q, [{type: 'minigame-save', name: 'взлом', save: 'x'.repeat(20001)}]).view.mini.save, null);
  const q2 = quest('onStart(function () { minigame("a", "net"); minigame("b", "net"); });');
  const r2 = apply(q2, newGame(q2, 'p'), {type: 'start', at: T});
  const second = {view: viewOf(q2, r2.state), notes: r2.notes};
  // one at a time: the second one is an error, and the whole reaction is undone (a transaction, D-034)
  assert.equal(second.view.mini, null);
  assert.ok(second.notes.some(n => n.type === 'script-error' && /still open/.test(n.message)));
  const stopped = play(quest(`${LAB}\nonSignal("время", function () { stopMinigame("взлом"); });\nonStart(function () { signal("время"); });`), []);
  assert.equal(stopped.view.mini, null);
  assert.equal(stopped.st.vars.door, 'stopped');
  assert.equal(cleanParams('net', ''), MINIGAMES.net.params);
  assert.throws(() => cleanParams('net', '5x5:abc'));
});

test('the analyzer knows the kinds; the robot plays both ends', () => {
  assert.ok(logicFindings(quest(''), 'onStart(function () { minigame("x", "chess"); });').some(f => f.code === 'an.no-minigame'));
  assert.ok(!logicFindings(quest(''), LAB).some(f => f.level === 'error'));
  const r = explore(quest(LAB));
  assert.ok(r.states >= 3); // open → solved, open → gave up
  assert.deepEqual(r.scriptErrors, []);
});

// D-053: the random stream per player (old quests) or per playthrough (new quests); a resumed game keeps its draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply} from '../public/engine/game.js';
import {newQuest, validateQuest} from '../public/quest/format.js';
import {newRun} from '../public/player/run.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = random => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-r', title: 'r', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x', ...(random ? {random} : {})},
  vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [],
  script: {code: 'onStart(function () { set("n", Math.floor(random() * 1000000)); });'}});
const draw = (q, run) => apply(q, newGame(q, 'p1', null, run), {type: 'start', at: T}).state;
const runOf = seed => ({id: `r-${seed}`, seed});

test('per player (old quests): every playthrough of a player draws the same, a run changes nothing', () => {
  const q = quest();
  assert.equal(draw(q, runOf(1)).vars.n, draw(q, runOf(2)).vars.n);
  assert.equal(draw(q, runOf(1)).run, undefined);
});

test('per playthrough: a new run draws anew; the run id is in the game', () => {
  const q = quest('run');
  const a = draw(q, runOf(11)), b = draw(q, runOf(987654));
  assert.notEqual(a.vars.n, b.vars.n);
  assert.equal(a.run, 'r-11');
  assert.equal(draw(q, runOf(11)).vars.n, a.vars.n, 'the same seed — the same draws (tests use controlled seeds)');
});

test('per playthrough: a resumed game (saved and loaded) keeps its draws and goes on with the same stream', () => {
  const q = quest('run');
  const st = draw(q, runOf(5));
  const resumed = JSON.parse(JSON.stringify(st));
  assert.equal(resumed.vars.n, st.vars.n);
  assert.equal(resumed.seed, st.seed); assert.equal(resumed.rand, st.rand);
});

test('per playthrough without a run (robot, previews): reproducible from the player', () => {
  const q = quest('run');
  assert.equal(draw(q, null).vars.n, draw(q, null).vars.n);
});

test('new quests are per playthrough; the setting is validated', () => {
  assert.equal(newQuest('q-x', 'X').settings.random, 'run');
  assert.ok(JSON.stringify(validateQuest({...quest('dice')})).includes('settings.mode'));
});

test('newRun: a crypto seed and an id', () => {
  const r = newRun(n => new Uint8Array(n).fill(1));
  assert.equal(r.seed, 0x01010101); assert.match(r.id, /^r-/);
  assert.notEqual(newRun().seed, newRun().seed);
});

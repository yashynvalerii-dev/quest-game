// Free Play: a finish of an activity is a result, not the end of the world (QA 2026-12-09 blocker: the lab stopped
// feeding GPS and the clock after the first finish). Two activities in a row: after a1 finishes, a2 plays on —
// GPS, the clock, zones, characters, «take»; only `ends`, «завершить игру» or the organizer stop the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newGame, apply, viewOf, isPlaying} from '../public/engine/game.js';

const at = (lat, lon, r = 20) => ({kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 10, exitBufferPct: 15});
const quest = (ends = false) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-w', title: 'w', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [{id: 'log', kind: 'text', initial: ''}], participants: [],
  activities: [{id: 'a1', title: 'Первое', start: 't1', launch: 'block'}, {id: 'a2', title: 'Второе', start: 't2', launch: 'block'}],
  nodes: [
    {id: 't1', type: 'task', activity: 'a1', title: 't1', text: 'x', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'script'}]}},
    {id: 'end1', type: 'finish', activity: 'a1', text: 'Готово', ...(ends ? {ends: true} : {})},
    {id: 't2', type: 'task', activity: 'a2', title: 't2', text: 'y', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'script'}]}},
    {id: 'end2', type: 'finish', activity: 'a2', text: 'Готово 2'}],
  edges: [{from: 't1', to: 'end1'}, {from: 't2', to: 'end2'}],
  zones: [{id: 'shop', title: 'Мастерская', place: at(50.002, 10)}],
  items: [{id: 'gear', title: 'Шестерёнка', props: {}}, {id: 'g1', of: 'gear', start: {where: 'step', step: 'shop'}}],
  characters: [{id: 'npc', title: 'Торговец', place: at(50, 10), commands: [{id: 'go', title: 'go'}]}],
  script: {code: `
onCommand("npc", "go", function () { if (taskOpen("t1")) { completeTask("t1"); startActivity("a2"); } });
onEnter("shop", function () { set("log", get("log") + "+shop"); });
onExit("shop", function () { set("log", get("log") + "-shop"); });
onTimer("late", function () { set("log", get("log") + "timer"); });
onStart(function () { startActivity("a1"); timer("late", 60); });`}});
const gps = (lat, lon) => ({type: 'gps', lat, lon, accuracy: 3});
function run(q, events) {
  let st = newGame(q, 'p'); let t = Date.UTC(2026, 0, 3, 10, 0);
  for (const ev of [{type: 'start'}, ...events]) {
    if (!isPlaying(st) && ev.type !== 'start') continue; // what every client does
    st = apply(q, st, {...ev, at: (t += 2000)}).state;
  }
  return st;
}
const near = n => Array.from({length: n}, () => gps(50, 10));
const shop = n => Array.from({length: n}, () => gps(50.002, 10));

test('after the first finish the world plays on: GPS, zones, the clock, «take», the second activity', () => {
  const q = quest();
  const st = run(q, [...near(3), {type: 'command', obj: 'npc', command: 'go'}, ...shop(4), ...Array.from({length: 30}, () => ({type: 'tick'})), ...shop(1),
    {type: 'command', obj: 'g1', command: 'take'}, ...near(3)]);
  assert.ok(st.finished, 'the result for the rating stays');
  assert.equal(st.finished.activity, 'a1');
  assert.ok(isPlaying(st), 'not ended');
  assert.equal(st.acts.a2.state, 'running');
  assert.match(st.vars.log, /\+shop/); assert.match(st.vars.log, /timer/); assert.match(st.vars.log, /-shop/);
  assert.equal(st.items.g1.at, 'player');
  assert.equal(viewOf(q, st).ended, null);
});

test('a finish marked «ends» stops the world: nothing is fed any more', () => {
  const q = quest(true);
  const st = run(q, [...near(3), {type: 'command', obj: 'npc', command: 'go'}, ...shop(4)]);
  assert.ok(st.ended);
  assert.equal(isPlaying(st), false);
  assert.doesNotMatch(st.vars.log, /\+shop/);
});

test('the lab feeds GPS and the clock by isPlaying, not by the first finish', () => {
  const src = readFileSync(new URL('../public/lab/lab.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /!p\.state\.finished/);
  assert.match(src, /if \(isPlaying\(p\.state\)\)/);
});

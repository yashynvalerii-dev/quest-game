// The recipe «Прибор» (owner 14.12): the example quest in downloads/ is valid, the robot finds no error, and both paths
// work — gave up → «готов к взлому», a new try without a new decoder; solved → «взломан», the door open, no new hack.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest, upgraded} from '../public/quest/format.js';
import {buildReport} from '../public/editor/analyze.js';

const raw = JSON.parse(readFileSync(new URL('../public/downloads/example-device.json', import.meta.url), 'utf8'));
const q = upgraded ? upgraded(raw) : raw;
const T = Date.UTC(2026, 0, 3, 10, 0);
const at = id => raw.zones.find(z => z.id === id).place;
const go = (ms, id) => [0, 1, 2, 3].map(i => [ms + i * 1000, {type: 'gps', lat: at(id).lat, lon: at(id).lon, accuracy: 3}]);
function play(steps) {
  let st = newGame(q, 'p');
  for (const [ms, ev] of [[0, {type: 'start'}], ...steps]) st = apply(q, st, {...ev, at: T + ms}).state;
  return {st, view: viewOf(q, st)};
}
const card = (r, id) => r.view.near.find(x => x.id === id);
const cmds = c => c.commands.map(x => `${x.id}${'off' in x ? `·${x.off}` : ''}`);
const press = (ms, obj, command) => [ms, {type: 'command', obj, command}];
const take = ms => press(ms, 'decoder1', 'take');
const ready = [...go(1000, 'cache'), take(6000), ...go(10000, 'terminal'), press(15000, 'terminal', 'install')];

test('the example is valid and the check finds no error', () => {
  const v = validateQuest(raw);
  assert.deepEqual((v.issues || []).filter(i => i.level === 'error'), []);
  assert.deepEqual(buildReport(q, raw.script.code).findings.filter(f => f.level === 'error'), []);
});

test('without the decoder: «Взломать · нужен декодер», install says where to look', () => {
  const r = play([...go(1000, 'terminal'), press(6000, 'terminal', 'install')]);
  assert.deepEqual(cmds(card(r, 'terminal')), ['install', 'hack·нужен декодер']);
  assert.equal(r.st.zones.terminal.story ?? 'new', 'new');
});

test('path 2: gave up → still «готов к взлому», a second try without a new decoder', () => {
  const r = play([...ready, press(16000, 'terminal', 'hack'), [17000, {type: 'minigame-end', name: 'взлом', result: 'gaveup'}], press(18000, 'terminal', 'hack')]);
  assert.equal(r.st.zones.terminal.story, 'active');
  assert.deepEqual(cmds(card(r, 'terminal')), ['hack']);
  assert.equal(r.st.mini?.kind, 'net', 'the second try runs');
});

test('path 1: solved → «Дверь открыта», no new hack, the door lets through', () => {
  let r = play([...ready, press(16000, 'terminal', 'hack'), [17000, {type: 'minigame-end', name: 'взлом', result: 'solved'}], press(18000, 'terminal', 'hack')]);
  assert.equal(card(r, 'terminal').text, 'Дверь открыта.');
  assert.deepEqual(cmds(card(r, 'terminal')), ['hack·уже взломан']);
  assert.equal(r.st.mini ?? null, null, 'no new hack');
  r = play([...ready, press(16000, 'terminal', 'hack'), [17000, {type: 'minigame-end', name: 'взлом', result: 'solved'}], ...go(20000, 'door')]);
  assert.deepEqual(cmds(card(r, 'door')), ['enter']);
  r = play([...ready, press(16000, 'terminal', 'hack'), [17000, {type: 'minigame-end', name: 'взлом', result: 'solved'}], ...go(20000, 'door'), press(25000, 'door', 'enter')]);
  assert.ok(r.st.ended);
});

test('the door is locked before: «Войти · заперто…»', () => {
  const r = play(go(1000, 'door'));
  assert.deepEqual(cmds(card(r, 'door')), ['enter·заперто — взломайте терминал']);
});

// Туман войны (Free Play stage 3) — logic from STALKER GPS mapKnowledge.js (b0162) — and zone switches («уровни»).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newFog, fogVisit, fogReveal, fogRankAt, fogCells, offset, KNOWLEDGE, FOG} from '../public/engine/fog.js';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';
import {buildReport} from '../public/editor/analyze.js';

const O = {lat: 50.98, lon: 11.03};
const at = (e, n) => offset(O, e, n);

test('ranks around a visit: explored 12 m, seen 50 m, inferred 85 m, unknown beyond', () => {
  const fog = newFog(true);
  fogVisit(fog, {...O, accuracy: 5});
  assert.equal(fogRankAt(fog, at(5, 0)), KNOWLEDGE.EXPLORED);
  assert.equal(fogRankAt(fog, at(40, 0)), KNOWLEDGE.SEEN);
  assert.equal(fogRankAt(fog, at(75, 0)), KNOWLEDGE.INFERRED);
  assert.equal(fogRankAt(fog, at(120, 0)), KNOWLEDGE.UNKNOWN);
  assert.ok(fogCells(fog).length > 200);
});

test('GPS care: an off fog, a poor fix and a tiny step change nothing; a fast walk is filled in; a spike is not', () => {
  const off = newFog(false);
  assert.equal(fogVisit(off, O), 0);
  const fog = newFog(true);
  assert.equal(fogVisit(fog, {...O, accuracy: 60}), 0, 'a poor fix');
  fogVisit(fog, O);
  assert.equal(fogVisit(fog, at(3, 0)), 0, 'closer than 8 m');
  fogVisit(fog, at(100, 0)); // a jog: 100 m between two fixes
  assert.equal(fogRankAt(fog, at(50, 0)), KNOWLEDGE.EXPLORED, 'the line between is explored');
  fogVisit(fog, at(1100, 0)); // a GPS spike of 1 km
  assert.equal(fogRankAt(fog, at(600, 0)), KNOWLEDGE.UNKNOWN);
  assert.equal(fogRankAt(fog, at(1100, 0)), KNOWLEDGE.EXPLORED);
});

test('reveal opens a place by its radius; ranks never go down', () => {
  const fog = newFog(false);
  fogReveal(fog, {...at(500, 500), radiusM: 40});
  assert.equal(fogRankAt(fog, at(530, 500)), KNOWLEDGE.EXPLORED);
  assert.equal(fogRankAt(fog, at(570, 500)), KNOWLEDGE.SEEN);
  fogReveal(fog, {...at(500, 500), radiusM: 5});
  assert.equal(fogRankAt(fog, at(530, 500)), KNOWLEDGE.EXPLORED);
  assert.ok(FOG.maxCells > 1000);
});

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', ...at(0, 0), radiusM: 30, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, settings = {}) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-f', title: 'Мир', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x', ...settings}, participants: [], nodes: [], edges: [],
  vars: [{id: 'n', kind: 'number', initial: 0}, {id: 'k', kind: 'text', initial: ''}],
  zones: [{id: 'cellar', title: 'Подвал', place: Z}, {id: 'gate', title: 'Ворота', place: {...Z, ...at(300, 0)}}], script: {code}});
const gps = (ms, p) => [ms, {type: 'gps', lat: p.lat, lon: p.lon, accuracy: 4}];
function play(q, steps) {
  let st = newGame(q, 'p');
  for (const [ms, ev] of steps) st = apply(q, st, {...ev, at: T + ms}).state;
  return st;
}
const stay = (from, p) => [0, 1, 2, 3].map(i => gps(from + i * 1000, p));

test('settings fog «on» opens it while walking; blocks switch it, open it at a zone, ask how known a place is', () => {
  const q = quest('onEnter("gate", function () { set("k", fogKnown("cellar")); fogReveal("cellar"); add("n", 1); });', {fog: 'on'});
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  let st = play(q, [[0, {type: 'start'}], ...stay(1000, at(300, 0))]);
  assert.equal(st.vars.k, 'unknown', 'the cellar 300 m away was not known');
  assert.equal(fogRankAt(st.fog, at(0, 0)), KNOWLEDGE.EXPLORED, 'then the block opened it');
  assert.equal(fogRankAt(st.fog, at(300, 5)), KNOWLEDGE.EXPLORED, 'the walk opened the gate');
  const off = quest('onStart(function () { fogOn(); }); onEnter("gate", function () { fogOff(); });');
  st = play(off, [[0, {type: 'start'}], ...stay(1000, at(300, 0)), ...stay(9000, at(300, 200))]);
  assert.equal(st.fog.on, false);
  assert.equal(fogRankAt(st.fog, at(300, 200)), KNOWLEDGE.UNKNOWN, 'off: no new knowledge');
  const bad = quest('onStart(function () { fogReveal("nowhere"); });');
  assert.ok(buildReport(bad, bad.script.code).findings.some(f => f.code === 'an.no-place'));
});

test('«уровни»: a zone switched off never fires with the player inside; on again → it fires; hide / show on the map', () => {
  const q = quest(`
    onStart(function () { disableZone("cellar"); showZone("gate"); });
    onEnter("cellar", function () { add("n", 1); });
    onEnter("gate", function () { enableZone("cellar"); hideZone("gate"); });`);
  let st = play(q, [[0, {type: 'start'}], ...stay(1000, at(0, 0))]);
  assert.equal(st.vars.n, 0, 'off: inside, but nothing happens');
  assert.deepEqual(viewOf(q, st).zones.map(z => z.id), ['gate']);
  st = play(q, [[0, {type: 'start'}], ...stay(1000, at(0, 0)), ...stay(10000, at(300, 0)), ...stay(20000, at(0, 0))]);
  assert.equal(st.vars.n, 1, 'on again: the cellar fires');
  assert.deepEqual(viewOf(q, st).zones, []);
});

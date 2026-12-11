// Navigation to a goal (owner 2026-12-06): arrow, «горячо-холодно», detector, a marker, distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {navLevel, bearingDeg, beepMs, areaMarker} from '../public/engine/nav.js';
import {logicFindings} from '../public/editor/analyze.js';
import {distanceM} from '../public/engine/v2.js';

const zone = (id, lat, lon, r = 10) => ({id, title: id, place: {kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 5, exitBufferPct: 15}});
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-n', title: 'n', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'd', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [], items: [], zones: [zone('cache', 50.001, 10)],
  hud: [{id: 'dist', title: 'До тайника', source: {kind: 'distance', ref: 'cache'}, show: 'number'}],
  script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, fixes) {
  let st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state; let t = T;
  for (const [lat, lon] of fixes) st = apply(q, st, {type: 'gps', lat, lon, accuracy: 3, at: (t += 2000)}).state;
  return {st, view: viewOf(q, st)};
}

test('the arrow: bearing, metres to the zone edge, closer / farther; the HUD shows the distance', () => {
  const q = quest('onStart(function () { navigate("cache", "arrow", "exact"); });');
  const {view} = play(q, [[50, 10], [50.0003, 10]]);
  assert.equal(view.nav.mode, 'arrow');
  assert.equal(view.nav.bearing, 0); // due north
  const edge = Math.round(distanceM({lat: 50.0003, lon: 10}, {lat: 50.001, lon: 10}) - 10);
  assert.equal(view.nav.distance, edge);
  assert.equal(view.nav.trend, 'closer');
  assert.equal(view.nav.marker.exact, true);
  assert.equal(view.hud[0].value, edge);
  const back = play(q, [[50, 10], [50.0003, 10], [49.9995, 10]]).view;
  assert.equal(back.nav.trend, 'farther');
});

test('«горячо-холодно» and the detector: levels by metres, a beep that quickens, an «примерно» marker that holds the goal', () => {
  assert.deepEqual([5, 30, 100, 400].map(navLevel), ['hot', 'warm', 'cool', 'cold']);
  assert.ok(beepMs(5) < beepMs(100) && beepMs(100) < beepMs(1000));
  assert.ok(Math.abs(bearingDeg({lat: 50, lon: 10}, {lat: 50, lon: 10.01}) - 90) < 1);
  const q = quest('onStart(function () { navigate("cache", "hotcold", "area"); }); onEnter("cache", function () { navOff(); });');
  let {view} = play(q, [[50, 10]]);
  assert.equal(view.nav.level, 'cool');
  const m = view.nav.marker;
  assert.equal(m.exact, false);
  assert.ok(distanceM(m, {lat: 50.001, lon: 10}) < m.radiusM); // the goal is inside the ring
  ({view} = play(q, [[50, 10], [50.001, 10], [50.001, 10], [50.001, 10]]));
  assert.equal(view.nav, null); // navOff on arrival
  assert.ok(areaMarker(zone('x', 1, 1).place, 'a').radiusM > 0);
});

test('the analyzer knows the goals', () => {
  const codes = c => logicFindings(quest(''), c).map(f => f.code);
  assert.ok(codes('onStart(function () { navigate("nowhere", "arrow", "none"); });').includes('an.no-place'));
  assert.ok(!codes('onStart(function () { navigate("cache", "arrow", "none"); });').includes('an.no-place'));
});

test('team (stage 5a): pings live 90 s, once per 10 s, seen by the team only; mates by the scenario\'s choice; onPing in the engine', async () => {
  const {newParty, addPing, seePing, pingsFor, visibleMembers, PING_TTL_MS} = await import('../public/party/team.js');
  let party = newParty();
  let r = addPing(party, {by: 'p1', team: 'A', kind: 'danger', lat: 50, lon: 10, now: 0});
  party = r.party;
  assert.equal(addPing(party, {by: 'p1', team: 'A', kind: 'here', lat: 50, lon: 10, now: 5000}).error, 'often');
  assert.equal(addPing(party, {by: 'p1', team: 'A', kind: 'boom', lat: 50, lon: 10, now: 20000}).error, 'kind');
  assert.equal(pingsFor(party, 'A', 1000).length, 1);
  assert.equal(pingsFor(party, 'B', 1000).length, 0);
  assert.equal(pingsFor(party, 'A', PING_TTL_MS + 1).length, 0);
  party = seePing(party, r.ping.id, 'p2');
  assert.deepEqual(party.pings[0].seen, ['p1', 'p2']);
  const members = [{id: 'p1', name: 'a', team: 'A', fix: {lat: 1, lon: 1, at: 0}}, {id: 'p2', name: 'b', team: 'A', fix: {lat: 1, lon: 1, at: 0}},
    {id: 'p3', name: 'c', team: 'B', fix: {lat: 1, lon: 1, at: 0}}];
  assert.deepEqual(visibleMembers(members, 'p1', 'team', 0).map(m => m.id), ['p2']);
  assert.deepEqual(visibleMembers(members, 'p1', 'all', 0).map(m => [m.id, m.mate]), [['p2', true], ['p3', false]]);
  assert.deepEqual(visibleMembers(members, 'p1', 'none', 0), []);
  const q = quest('onPing("danger", function (who) { add("d", 1); }); onStart(function () { showMates("none"); allowPings(false); });');
  let st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  st = apply(q, st, {type: 'ping', kind: 'danger', by: 'Игрок 2', at: T + 1000}).state;
  assert.equal(st.vars.d, 1);
  assert.deepEqual(viewOf(q, st).party, {mates: 'none', pings: false});
});

test('party (stage 5a-2): codes without look-alike letters; the database rules cover every path the page writes', async () => {
  const {newPartyCode, PARTY_CODE_RE} = await import('../public/cloud.js');
  const {readFileSync} = await import('node:fs');
  for (let i = 0; i < 50; i++) assert.match(newPartyCode(), PARTY_CODE_RE);
  assert.ok(!/[IO01]/.test(Array.from({length: 200}, () => newPartyCode()).join('')));
  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8')).rules;
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  const party = rules.parties.$code;
  for (const k of ['meta', 'quest', 'mem', 'pos', 'ping', 'seen']) assert.ok(party[k], k);
  assert.match(party.meta['.write'], /organizers/); // only organizers start a party
  assert.match(party.ping.$id['.write'], /!data\.exists\(\) && newData\.exists\(\)/); // a ping is never rewritten…
  assert.match(party.ping.$id['.write'], /!newData\.exists\(\) && data\.child\('by'\)\.val\(\) === auth\.uid/); // …only taken back by its author
});

test('«× убрать»: only the author takes his ping back, for everybody (owner 2026-12-11)', async () => {
  const {newParty, addPing, unPing, pingsFor} = await import('../public/party/team.js');
  const r = addPing(newParty(), {by: 'p1', team: 'A', kind: 'here', lat: 50, lon: 10, now: 0});
  assert.equal(pingsFor(unPing(r.party, r.ping.id, 'p2'), 'A', 1000).length, 1, 'not someone else');
  assert.equal(pingsFor(unPing(r.party, r.ping.id, 'p1'), 'A', 1000).length, 0);
});

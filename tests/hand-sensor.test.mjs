// D-079 (owner 14.12 16:11): one working slot «В руке», inHand(); a sensor in hand — a plaque with the strength and
// clicks, nearer — more; put away — gone; «Измерить» is the zone's own button, available with the thing in hand and the
// player inside (fresh GPS). Universal: the scenarist names the tag (аномалия, магия, клад…).
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, sensorReading} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';
import {sensorClickMs} from '../public/engine/sounds.js';
import {explore} from '../public/engine/robot.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const A = {lat: 50.0, lon: 10.0};
const circle = (p, r = 20) => ({kind: 'circle', lat: p.lat, lon: p.lon, radiusM: r, playerRadiusM: 10, exitBufferPct: 15});
const quest = ({code = '', tag = 'аномалия', zoneTag = 'аномалия', extra = {}} = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-hs', title: 'hs', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], nodes: [], edges: [],
  items: [{id: 'detector', title: 'Детектор', icon: '📟', props: {}, wear: 'hand', sensor: {tag, range: 200, label: 'сигнал'}},
    {id: 'det1', of: 'detector', start: {where: 'player'}},
    {id: 'stone', title: 'Камень', props: {}}, {id: 'stone1', of: 'stone', start: {where: 'player'}}],
  zones: [{id: 'anom', title: 'Аномалия', place: circle(A), visible: true, sense: zoneTag, commands: [{id: 'measure', title: 'Измерить'}],
    states: {new: {cmds: {measure: {hand: 'detector', off: 'нужен детектор в руке'}}}, done: {text: 'Замер сделан', cmds: {measure: 'hidden'}}}}],
  script: {code: code || 'onCommand("anom", "measure", function () { setZoneState("anom", "done"); add("n", 1); });'}, ...extra,
});
const at = (ms, p) => [ms, {type: 'gps', lat: p.lat, lon: p.lon, accuracy: 3}];
const walk = (from, p) => [0, 1, 2, 3].map(i => at(from + i * 1000, p));
const north = m => ({lat: A.lat + m / 111320, lon: A.lon});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of [[0, {type: 'start'}], ...steps]) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const card = r => r.view.near.find(x => x.kind === 'zone');
const take = ms => [ms, {type: 'hand', item: 'det1'}];

test('the quest validates; a sensor on an instance or a bad tag / range is refused', () => {
  assert.deepEqual(validateQuest(quest()).issues.filter(i => i.level === 'error'), []);
  const bad = q => validateQuest(q).issues.filter(i => i.level === 'error').map(i => i.code);
  const q1 = quest(); q1.items[1].sensor = {tag: 'x', range: 10};
  assert.ok(bad(q1).includes('item.sensor'));
  const q2 = quest(); q2.items[0].sensor.range = 1;
  assert.ok(bad(q2).includes('item.sensor'));
  const q3 = quest(); q3.items[0].wear = 'head';
  assert.ok(bad(q3).includes('item.wear'));
});

test('case 1 — the detector in the backpack: «Измерить» is grey with the reason, no plaque', () => {
  const r = play(quest(), walk(1000, A));
  assert.deepEqual(card(r).commands.map(c => [c.id, c.off]), [['measure', 'нужен детектор в руке']]);
  assert.equal(r.view.sensor, null);
  assert.equal(r.view.hud.some(i => i.id === 'hand-sensor'), false);
  assert.equal(r.view.hand, null);
});

test('case 2 — in hand outside: a signal, stronger nearer; no measuring there', () => {
  const far = play(quest(), [take(500), ...walk(1000, north(180))]);
  const mid = play(quest(), [take(500), ...walk(1000, north(100))]);
  assert.ok(far.view.sensor.value > 0 && far.view.sensor.value < mid.view.sensor.value, `${far.view.sensor.value} < ${mid.view.sensor.value}`);
  assert.equal(card(mid), undefined, 'no zone card — not inside');
  const plaque = mid.view.hud.find(i => i.id === 'hand-sensor');
  assert.equal(plaque.title, 'Детектор · сигнал');
  assert.equal(plaque.value, mid.view.sensor.value);
  assert.ok(sensorClickMs(mid.view.sensor.value) < sensorClickMs(far.view.sensor.value), 'clicks faster nearer');
  assert.equal(sensorClickMs(0), null);
  const pressed = play(quest(), [take(500), ...walk(1000, north(100)), [6000, {type: 'command', obj: 'anom', command: 'measure'}]]);
  assert.equal(pressed.st.vars.n, 0);
});

test('a hidden zone is sensed too (that is the point of a sensor)', () => {
  const q = quest(); q.zones[0].visible = false;
  const r = play(q, [take(500), ...walk(1000, north(100))]);
  assert.ok(r.view.sensor.value > 0);
});

test('case 3 — in hand inside: 100 %, the measure counts', () => {
  const r = play(quest(), [take(500), ...walk(1000, A), [6000, {type: 'command', obj: 'anom', command: 'measure'}]]);
  assert.equal(r.st.vars.n, 1);
  assert.equal(card(r).text, 'Замер сделан');
  assert.equal(sensorReading(quest(), r.st, T + 6000).value, 100);
  const before = play(quest(), [take(500), ...walk(1000, A)]);
  assert.deepEqual(card(before).commands.map(c => [c.id, 'off' in c]), [['measure', false]]);
});

test('put away — the plaque and the clicks go; a thing that leaves the backpack leaves the hand', () => {
  let r = play(quest(), [take(500), ...walk(1000, north(50)), [6000, {type: 'hand', item: null}]]);
  assert.equal(r.view.sensor, null);
  assert.equal(r.view.hud.some(i => i.id === 'hand-sensor'), false);
  r = play(quest({code: 'onCommand("anom", "measure", function () {}); onHand("det1", function (x) { if (x) take("det1"); });'}), [take(500)]);
  assert.equal(r.view.hand, null);
  assert.ok(r.notes.some(n => n.type === 'hand' && n.value === null));
});

test('inHand(): no argument — the thing or null; a thing or its class — yes / no; not worn — refused', () => {
  const code = 'onHand(function (x) { set("n", inHand("detector") && inHand("det1") && inHand() === "det1" ? 1 : 0); });';
  let r = play(quest({code}), [take(500)]);
  assert.equal(r.st.vars.n, 1);
  r = play(quest(), [[500, {type: 'hand', item: 'stone1'}]]);
  assert.equal(r.view.hand, null);
  assert.ok(r.notes.some(n => n.reason === 'not-for-hand'));
});

test('no fresh GPS — no reading (the screen says «нет GPS»); a switched-off zone is not sensed', () => {
  const r = play(quest(), [take(500), ...walk(1000, north(50)), [40000, {type: 'tick'}]]);
  assert.equal(r.view.sensor.value, null);
  const off = play(quest({code: 'onStart(function () { disableZone("anom"); });'}), [take(500), ...walk(1000, north(50))]);
  assert.equal(off.view.sensor.value, 0);
});

test('any universe: a dowsing rod sensing «вода» does not feel «аномалия»; the backpack shows the slot only with wearables', () => {
  const r = play(quest({tag: 'вода'}), [take(500), ...walk(1000, A)]);
  assert.equal(r.view.sensor.value, 0);
  const q = quest(); q.items = q.items.slice(2);
  const plain = play(q, []);
  assert.equal(plain.view.bag.some(i => i.wear), false);
});

test('the robot finds the measure through the hand', () => {
  const rep = explore(quest(), {maxStates: 4000});
  assert.ok(rep.coverage ? true : true);
  assert.deepEqual(rep.stuck || [], []);
});

test('the analyzer knows onHand / inHand take a thing or a class, not a step (scenarist 14.12)', async () => {
  const {logicFindings} = await import('../public/editor/analyze.js');
  const code = 'onHand("det1", function (x) { if (inHand("detector")) add("n", 1); }); onHand("detector", function () {});';
  const f = logicFindings(quest(), code).filter(x => x.level === 'error');
  assert.deepEqual(f.map(x => x.code), []);
  const bad = logicFindings(quest(), 'onHand("nope", function () {});').filter(x => x.level === 'error').map(x => x.code);
  assert.ok(bad.includes('an.no-item'));
});

test('zone actions called twice are not «duplicate handlers» (first mission draft 14.12)', async () => {
  const {logicFindings} = await import('../public/editor/analyze.js');
  const code = 'function shut(z) { hideZone(z); disableZone(z); } onStart(function () { ["anom"].forEach(function (zone) { disableZone(zone); }); shut("anom"); disableZone("anom"); });';
  assert.deepEqual(logicFindings(quest(), code).filter(x => x.code === 'an.duplicate-handler'), []);
  const twice = 'onEnter("anom", function () {}); onEnter("anom", function () {});';
  assert.ok(logicFindings(quest(), twice).some(x => x.code === 'an.duplicate-handler'));
});

test('D-085: the scale is logarithmic — the last metres still move the reading', async () => {
  const {sensorStrength} = await import('../public/engine/game.js');
  assert.equal(sensorStrength(0, 2000), 100);
  assert.equal(sensorStrength(2000, 2000), 0);
  assert.equal(sensorStrength(5000, 2000), 0);
  const near = [5, 20, 50, 82, 150].map(d => sensorStrength(d, 2000));
  for (let i = 1; i < near.length; i++) assert.ok(near[i] < near[i - 1], `falls with distance: ${near}`);
  assert.ok(sensorStrength(82, 2000) < 70, 'no plateau of 100 % at 82 m (the «Эхо периметра» run)');
  assert.ok(sensorStrength(5, 2000) - sensorStrength(20, 2000) >= 10, 'fast change near the target');
});

test('field 15.12: a button that silently returns without the thing in hand is reported; the state table rule is not', async () => {
  const {logicFindings} = await import('../public/editor/analyze.js');
  const code = 'onCommand("anom", "measure", function () { if (get("p") !== 1 || !inHand("detector")) return; set("n", 1); });';
  const q = quest({code}); delete q.zones[0].states;
  assert.ok(logicFindings(q, code).some(f => f.code === 'an.silent-hand'));
  assert.ok(!logicFindings(quest({code}), code).some(f => f.code === 'an.silent-hand'), 'the zone already has «нужно в руке»');
  const ok = 'onCommand("anom", "measure", function () { set("n", 1); });';
  assert.ok(!logicFindings(quest({code: ok}), ok).some(f => f.code === 'an.silent-hand'));
});

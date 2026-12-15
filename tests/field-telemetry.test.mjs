// The playtest sees what it checks (owner 14.12 19:27): the hand, the sensor's signal on the way (samples ≤ every 5 s,
// only when changed), a grey button pressed and why, and the look a mini-game opened with.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, sensorReading} from '../public/engine/game.js';
import {newFieldLog, engineNotes, sensorSample, fieldMarkdown, fieldKml, SENSOR_SAMPLE_MS} from '../public/player/fieldlog.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const A = {lat: 50.0, lon: 10.0};
const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-ft', title: 'ft', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], nodes: [], edges: [],
  items: [{id: 'detector', title: 'Детектор', props: {}, wear: 'hand', sensor: {tag: 'аномалия', range: 200, label: 'сигнал'}}, {id: 'det1', of: 'detector', start: {where: 'player'}}],
  zones: [{id: 'anom', title: 'Аномалия', place: {kind: 'circle', lat: A.lat, lon: A.lon, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15}, visible: true, sense: 'аномалия',
    commands: [{id: 'measure', title: 'Измерить'}], states: {new: {cmds: {measure: {hand: 'detector', off: 'нужен детектор в руке'}}}}}],
  minigames: [{id: 'mini1', kind: 'net', title: 'Контур', colours: {bg: '#101010'}}],
  script: {code: 'onCommand("anom", "measure", function () { minigame("m", "mini1", "", {colours: {wire: "#ff0000"}}); });'}};
const north = m => ({lat: A.lat + m / 111320, lon: A.lon});

test('the field report shows the hand, the grey button, the signal on the way and the mini-game look', () => {
  const log = newFieldLog({questId: quest.id, title: quest.title, code: 'X', version: 'v', device: {}});
  let st = newGame(quest, 'p');
  const step = (ms, ev, fix = null) => { const r = apply(quest, st, {...ev, at: T + ms}); st = r.state; engineNotes(log, quest, st, r.notes, fix, T + ms); };
  step(0, {type: 'start'});
  for (const [ms, m] of [[1000, 0], [2000, 0], [3000, 0], [4000, 0]]) step(ms, {type: 'gps', ...north(m), accuracy: 3}, {...north(m), accuracy: 3});
  step(5000, {type: 'command', obj: 'anom', command: 'measure'}); // grey: not in hand
  step(6000, {type: 'hand', item: 'det1'});
  let t = 7000;
  for (const m of [180, 120, 60]) {
    for (let i = 0; i < 3; i++) { t += 1000; step(t, {type: 'gps', ...north(m), accuracy: 3}, {...north(m), accuracy: 3}); }
    sensorSample(log, sensorReading(quest, st, T + t), {...north(m), accuracy: 3}, T + t);
    sensorSample(log, sensorReading(quest, st, T + t + 1000), {...north(m), accuracy: 3}, T + t + 1000); // too soon: not kept
    t += SENSOR_SAMPLE_MS;
  }
  for (let i = 0; i < 4; i++) { t += 1000; step(t, {type: 'gps', ...north(0), accuracy: 3}, {...north(0), accuracy: 3}); }
  step(t + 1000, {type: 'command', obj: 'anom', command: 'measure'});
  const md = fieldMarkdown(log, {quest, st, now: T + t + 2000});
  assert.match(md, /нажал серую «Измерить» — не сработала: нужен детектор в руке/);
  assert.match(md, /✋ взял в руку «Детектор»/);
  assert.match(md, /## Прибор в руке/);
  const vals = log.events.filter(e => e.type === 'sensor').map(e => e.value);
  assert.equal(vals.length, 3);
  assert.ok(vals[0] < vals[1] && vals[1] < vals[2], vals.join(' < '));
  assert.match(md, /📟 «Детектор» сигнал \d+ % · до «Аномалия» \d+ м/);
  assert.match(md, /мини-игра «m» открыта: «Контур», поле \S+ · bg #101010, wire #ff0000/);
  assert.match(fieldKml(log, quest), /📟 «Детектор» сигнал/);
});

test('taken away by the scenario is not «put away»; a sample is due only when changed and 5 s later', async () => {
  const {noteWords} = await import('../public/lab/notes.js');
  const {sensorDue} = await import('../public/player/fieldlog.js');
  const q = {...quest, script: {code: 'onHand(function (x) { if (x) take("det1"); });'}};
  let st = newGame(q, 'p');
  st = apply(q, st, {type: 'start', at: T}).state;
  const r = apply(q, st, {type: 'hand', item: 'det1', at: T + 1000});
  const words = r.notes.map(n => noteWords(q, r.state, n)).filter(Boolean).join(' | ');
  assert.match(words, /больше не в руке — забран из рюкзака/);
  assert.doesNotMatch(words, /убрал «Детектор» в рюкзак/);
  assert.equal(sensorDue(null, {value: 10, item: 'a'}, 0), true);
  assert.equal(sensorDue({at: 0, value: 10, item: 'a'}, {value: 20, item: 'a'}, 4000), false);
  assert.equal(sensorDue({at: 0, value: 10, item: 'a'}, {value: 10, item: 'a'}, 9000), false);
  assert.equal(sensorDue({at: 0, value: 10, item: 'a'}, {value: 20, item: 'a'}, 5000), true);
});

test('the journal names a zone as the player sees it (zoneTitle)', async () => {
  const {noteWords} = await import('../public/lab/notes.js');
  const q = {...quest, script: {code: 'onStart(function () { zoneTitle("anom", "Контрольная метка «Волна»"); });'}};
  let st = newGame(q, 'p');
  st = apply(q, st, {type: 'start', at: T}).state;
  const notes = [];
  for (let i = 0; i < 4; i++) { const r = apply(q, st, {type: 'gps', ...A, accuracy: 3, at: T + 1000 * (i + 1)}); st = r.state; notes.push(...r.notes); }
  const words = notes.map(n => noteWords(q, st, n)).filter(Boolean).join(' | ');
  assert.match(words, /Контрольная метка «Волна»/);
});

test('the diary, the sensor and the report name a zone as the player sees it (zoneTitle)', async () => {
  const {sensorText} = await import('../public/player/fieldlog.js');
  assert.equal(sensorText({title: 'Приёмник', value: 50, near: 'z1', nearTitle: 'Маяк «Рубеж»', distM: 40}, {zones: [{id: 'z1', title: 'Зона 57'}]}),
    '📟 «Приёмник» 50 % · до «Маяк «Рубеж»» 40 м');
  assert.equal(sensorText({title: 'Приёмник', value: 50, near: 'z1', distM: 40}, {zones: [{id: 'z1', title: 'Зона 57'}]}),
    '📟 «Приёмник» 50 % · до «Зона 57» 40 м');
});

test('a GPS pause while the screen was off is not counted as a GPS failure (field 15.12)', async () => {
  const fl = await import('../public/player/fieldlog.js');
  const log = fl.newFieldLog ? fl.newFieldLog({}, 0) : null;
  if (!log) return;
  const fix = {lat: 50, lon: 10, accuracy: 3};
  fl.gpsFix(log, fix, 1000);
  fl.addEvent(log, 'hidden', {}, 2000);
  fl.addEvent(log, 'visible', {}, 100000);
  fl.gpsFix(log, fix, 101000);
  fl.gpsFix(log, fix, 200000);
  const gaps = log.events.filter(e => e.type === 'gps-gap');
  assert.equal(gaps.length, 2);
  assert.equal(gaps[0].screen, true);
  assert.equal(gaps[1].screen, undefined);
});

test('the zones section of the field report names a zone as the player saw it (zoneTitle, field 15.12)', () => {
  const q = {...quest, script: {code: 'onStart(function () { zoneTitle("anom", "Маяк «Сумрак»"); });'}};
  const log = newFieldLog({questId: q.id, title: q.title, code: 'X', version: 'v', device: {}});
  const st = apply(q, newGame(q, 'p'), {type: 'start', at: T}).state;
  assert.match(fieldMarkdown(log, {quest: q, st, now: T + 1000}), /«Маяк «Сумрак»» \(anom/);
});

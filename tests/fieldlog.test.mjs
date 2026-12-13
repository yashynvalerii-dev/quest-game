// The field report (D-051): journal, GPS statistics, zone visits with distances, Markdown and KML.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply} from '../public/engine/game.js';
import {FIELD, newFieldLog, addEvent, gpsFix, engineNotes, zoneVisits, fieldMarkdown, fieldKml, deviceFromUserAgent} from '../public/player/fieldlog.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q-f', title: 'Поле', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], nodes: [], edges: [],
  zones: [{id: 'door', title: 'Дверь', visible: true, place: {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 5, playerRadiusM: 10, exitBufferPct: 15}}],
  script: {code: 'onEnter("door", function () { say("Вошёл"); });'}};

function walk(points) {
  const log = newFieldLog({questId: quest.id, title: quest.title, code: 'ABC234', version: 'v', device: {model: 'Pixel 7'}, at: T});
  let st = newGame(quest, 'p');
  st = apply(quest, st, {type: 'start', at: T}).state;
  for (const [ms, lat, acc] of points) {
    const fix = {lat, lon: 10.0, accuracy: acc};
    gpsFix(log, fix, T + ms);
    const r = apply(quest, st, {type: 'gps', ...fix, at: T + ms});
    st = r.state;
    engineNotes(log, quest, st, r.notes, fix, T + ms);
  }
  return {log, st};
}
const IN = 50.00003, OUT = 50.001; // ~3 m and ~110 m from the centre

test('zone entries carry the distance, the threshold and the GPS accuracy; a quick return is a flicker', () => {
  const pts = [];
  let ms = 0;
  for (const lat of [OUT, IN, IN, IN, IN, OUT, OUT, IN, IN, IN, IN]) pts.push([(ms += 1000), lat, 4]);
  const {log} = walk(pts);
  const v = zoneVisits(log).door;
  assert.equal(v.ins, 2); assert.equal(v.outs, 1); assert.equal(v.flicker, 1);
  const first = v.list[0];
  assert.equal(first.limitM, 15); assert.ok(first.distM < 5); assert.equal(first.acc, 4);
  assert.ok(log.events.some(e => e.note === 'message' || /Вошёл/.test(e.text || '')), 'the script\'s say() is in the journal');
});

test('GPS statistics, sampled track, gaps', () => {
  const {log} = walk([[1000, OUT, 4], [2000, OUT, 8], [40000, OUT, 30], [41000, OUT, 70]]);
  assert.equal(log.gps.n, 4); assert.equal(log.gps.max, 70);
  assert.deepEqual(log.gps.buckets, [1, 1, 0, 1, 1]);
  assert.equal(log.track.length, 2, 'every 10 s or 15 m');
  assert.ok(log.events.some(e => e.type === 'gps-gap' && e.sec === 38));
});

test('the Markdown report: sections, the zone lines, the player state, the script', () => {
  const {log, st} = walk([[1000, OUT, 4], [2000, IN, 4], [3000, IN, 4], [4000, IN, 4], [5000, IN, 4]]);
  addEvent(log, 'battery', {level: 80, charging: false}, T + 6000);
  addEvent(log, 'battery', {level: 76, charging: false}, T + 300000);
  const md = fieldMarkdown(log, {quest, st, name: 'Валерий', version: 'v0.76', now: T + 600000});
  for (const s of ['# Полевой отчёт: Поле', '## GPS', '## Зоны', '## Журнал', '## Состояние игры сейчас', '## Код сценария', 'Pixel 7', '80 % → 76 %', 'порог 15 м'])
    assert.ok(md.includes(s), s);
});

test('KML: zones, the track split at gaps, events', () => {
  const {log} = walk([[1000, OUT, 4], [12000, IN, 4], [13000, IN, 4], [14000, IN, 4], [15000, IN, 4], [200000, OUT, 5], [211000, OUT + 0.0002, 5]]);
  const kml = fieldKml(log, quest);
  assert.ok(kml.startsWith('<?xml')); assert.ok(kml.includes('<name>Дверь</name>'));
  assert.equal((kml.match(/<styleUrl>#track<\/styleUrl>/g) || []).length, 2, 'a gap over a minute is not joined');
  assert.ok(kml.includes('#in'));
});

test('device from the user agent (Radar Fox)', () => {
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile').model, 'Pixel 7');
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 10; K) Chrome/140', {model: 'SM-G991B', platformVersion: '14.0.0'}).os, 'Android 14.0.0');
});

test('the journal keeps its start when full', () => {
  const log = newFieldLog({at: T});
  addEvent(log, 'start', {}, T);
  for (let i = 0; i < FIELD.maxEvents + 50; i++) addEvent(log, 'x', {}, T + i);
  assert.equal(log.events.length, FIELD.maxEvents); assert.equal(log.events[0].type, 'start');
});

test('KML: a contour zone has its GPS margin line too (field test 13.12)', () => {
  const rings = [[[50.001, 10.001], [50.0012, 10.001], [50.0012, 10.0013], [50.001, 10.0013], [50.001, 10.001]]];
  const q = {...quest, zones: [...quest.zones, {id: 'house', title: 'Дом', visible: true,
    place: {kind: 'object', lat: 50.0011, lon: 10.00115, playerRadiusM: 10, exitBufferPct: 15, shape: {type: 'area', rings}}}]};
  const log = newFieldLog({questId: q.id, title: q.title, code: 'ABC234', version: 'v', device: {}, at: T});
  const kml = fieldKml(log, q);
  assert.ok(kml.includes('<name>Дом: с запасом GPS</name>'));
  assert.ok(kml.includes('<name>Дверь: с запасом GPS</name>'));
});

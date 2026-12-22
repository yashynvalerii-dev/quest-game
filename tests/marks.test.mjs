// D-100 step 1: «Мои пометки» — Trip Group's shapes tool on the player's map, kept on this phone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ru from '../public/locales/ru.js';
import {packGeometry, measureText, normStyle, normLabel, labelText, pathOptions, clampSize, KINDS, MAX_VERTICES} from '../public/player/marks.js';
import {createLocalStore, MARKS_LIMIT, PALETTE} from '../public/player/marks-host.js';
import {MAP_BUTTONS, MAP_DEFAULTS} from '../public/player/mapdata.js';

const fakeStorage = (init = {}) => { const m = new Map(Object.entries(init)); return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m}; };

test('geometry is packed with 6 decimals and refused when empty or too large', () => {
  const g = packGeometry({type: 'LineString', coordinates: [[11.0300001234, 50.98], [11.031, 50.981]]});
  assert.deepEqual(JSON.parse(g).coordinates[0], [11.03, 50.98]);
  assert.equal(packGeometry({type: 'LineString', coordinates: [[1, 2]]}), null);
  assert.equal(packGeometry({type: 'LineString', coordinates: Array.from({length: MAX_VERTICES + 1}, (_, i) => [i / 1e5, 0])}), null);
  assert.equal(packGeometry(null), null);
});

test('sizes: a line in metres, a square of 100 m by its area and perimeter, a circle by its radius', () => {
  const line = {kind: 'line', geo: JSON.stringify({type: 'LineString', coordinates: [[11, 50], [11, 50.001]]})};
  assert.equal(measureText(line), '111 m');
  const d = 100 / 111195, dl = d / Math.cos(50 * Math.PI / 180);
  const sq = {kind: 'rect', geo: JSON.stringify({type: 'Polygon', coordinates: [[[11, 50], [11 + dl, 50], [11 + dl, 50 + d], [11, 50 + d], [11, 50]]]})};
  assert.match(measureText(sq), /^(99\d\d|100\d\d) m² · 400 m$/);
  assert.equal(measureText({kind: 'circle', r: 50}), 'r 50 m · 7854 m²');
  assert.equal(labelText({...line, label: {text: 'Тропа'}, measure: true}), 'Тропа · 111 m');
});

test('styles and labels fall back to safe values', () => {
  assert.deepEqual(normStyle({color: 'red', weight: 5, dash: 'x', fill: 2}), {color: '#e53935', weight: 4, dash: 'solid', fill: 0.2});
  assert.equal(pathOptions({weight: 2, dash: 'dashed'}).dashArray, '6 4');
  assert.equal(normLabel({text: 'x'.repeat(99), size: 99}).text.length, 60);
  assert.equal(normLabel({size: 99}).size, 14);
  assert.equal(clampSize('40'), 28);
  for (const c of PALETTE) assert.match(c, /^#[0-9a-f]{6}$/);
});

test('the local store keeps the marks on this phone, survives a reload and refuses broken data', () => {
  const st = fakeStorage();
  let seen = null, now = 1000;
  const a = createLocalStore(st, 'qg.marks.mine', items => { seen = items; }, () => now);
  const id = a.add({kind: 'circle', c: [50.98, 11.03], r: 20, style: {}});
  assert.ok(id && seen.length === 1);
  now = 2000; a.update(id, {r: 30, t: 1, id: 'other'});
  assert.deepEqual(a.list()[0], {kind: 'circle', c: [50.98, 11.03], r: 30, style: {}, id, t: 1000});
  const b = createLocalStore(st, 'qg.marks.mine');
  assert.equal(b.list().length, 1, 'kept after a reload');
  b.remove(id); assert.equal(createLocalStore(st, 'qg.marks.mine').list().length, 0);
  const bad = fakeStorage({k: JSON.stringify([{id: 'a', kind: 'bomb'}, null, {kind: 'line'}, {id: 'b', kind: 'line', geo: '{}'}])});
  assert.deepEqual(createLocalStore(bad, 'k').list().map(s => s.id), ['b']);
  assert.deepEqual(createLocalStore(fakeStorage({k: 'not json'}), 'k').list(), []);
  const full = createLocalStore(fakeStorage({k: JSON.stringify(Array.from({length: MARKS_LIMIT}, (_, i) => ({id: `m${i}`, kind: 'marker', c: [0, 0]})))}), 'k');
  assert.equal(full.add({kind: 'marker', c: [1, 1]}), null, 'a limit keeps the phone storage safe');
});

test('the ✏️ button, its gear switch and every text of the tool are in place', () => {
  assert.ok(MAP_BUTTONS.includes('marks') && MAP_DEFAULTS.buttons.marks === true);
  for (const k of ['pmap.marks', 'pmap.marks.short', 'pmap.btn.marks', 'phelp.map.btn.marks.title', 'phelp.map.btn.marks.text']) assert.ok(ru[k], k);
  const src = readFileSync(new URL('../public/player/marks.js', import.meta.url), 'utf8') + readFileSync(new URL('../public/player/marks-host.js', import.meta.url), 'utf8');
  const keys = new Set();
  for (const m of src.matchAll(/\b(?:tx|T)\('([A-Za-z_]+)'\)/g)) keys.add(m[1]);
  for (const k of KINDS) { keys.add(`shape_${k}`); keys.add(`shpHint_${k}`); }
  for (const k of ['vertex', 'drag', 'rotate', 'cut', 'style']) keys.add(`shpMode_${k}`);
  for (const k of ['shpText', 'shpLabel', 'lblCenter', 'lblAbove', 'lblBelow', 'lblRight', 'lblLeft']) keys.add(k);
  for (const k of keys) assert.ok(ru[`marks.${k}`], `marks.${k}`);
  const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("'/player/marks.js'") && sw.includes("'/player/marks-host.js'"), 'offline shell');
});

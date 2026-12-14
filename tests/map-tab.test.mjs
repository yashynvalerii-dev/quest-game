// D-063: the player's map tab — base maps as the quest allows, the trail (Trip Group's track logic), the scenarist's word.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BASEMAPS, allowedBasemaps, pickBasemap, makeBasemap} from '../public/map/basemaps.js';
import {addPoint, trailSegments, cleanTrail, TRAIL_LIMIT} from '../public/player/trail.js';
import {validateQuest, newQuest} from '../public/quest/format.js';

test('base maps: all by default; the scenarist narrows the list and sets the default', () => {
  assert.deepEqual(allowedBasemaps({}).allowed, BASEMAPS);
  assert.equal(allowedBasemaps({}).def, 'osm');
  const q = {settings: {basemaps: ['sat', 'hybrid'], basemap: 'hybrid'}};
  assert.deepEqual(allowedBasemaps(q), {allowed: ['sat', 'hybrid'], def: 'hybrid'});
  assert.equal(pickBasemap(q, 'osm'), 'hybrid', 'a picture the quest does not allow → its default');
  assert.equal(pickBasemap(q, 'sat'), 'sat');
  assert.equal(pickBasemap(q, 'none'), 'none', 'our own map only is always allowed');
});

test('base maps: each id makes a Leaflet layer', () => {
  const made = [];
  const L = {tileLayer: (url, o) => { made.push(url); return {url, o}; }, layerGroup: list => ({list})};
  for (const id of BASEMAPS) assert.ok(makeBasemap(L, id));
  assert.ok(made.some(u => u.includes('opentopomap')) && made.some(u => u.includes('World_Imagery')) && made.some(u => u.includes('openstreetmap')));
});

test('the format: allowed base maps, default, trail', () => {
  const q = {...newQuest('q-map', 'm'), settings: {...newQuest('q-map', 'm').settings, contact: 'x'}};
  assert.equal(validateQuest({...q, settings: {...q.settings, basemaps: ['sat'], basemap: 'sat', trail: false}}).ok, true);
  assert.equal(validateQuest({...q, settings: {...q.settings, basemaps: []}}).ok, false);
  assert.equal(validateQuest({...q, settings: {...q.settings, basemap: 'google'}}).ok, false);
  assert.equal(validateQuest({...q, settings: {...q.settings, trail: 'yes'}}).ok, false);
});

const T = Date.UTC(2026, 0, 3, 10, 0);
const at = (lat, sec, acc = 4) => ({lat, lon: 10, accuracy: acc, at: T + sec * 1000});

test('the trail: a point after movement or 5 s, standing jitter dropped, a limit', () => {
  let p = [];
  p = addPoint(p, at(50, 0));
  p = addPoint(p, at(50.000001, 1)); // 0.1 m, 1 s — the same
  assert.equal(p.length, 1);
  p = addPoint(p, at(50.0001, 2)); // 11 m
  p = addPoint(p, at(50.0001, 8)); // standing, but 6 s
  assert.equal(p.length, 3);
  let many = [];
  for (let i = 0; i < TRAIL_LIMIT + 20; i++) many = addPoint(many, at(50 + i * 0.0001, i * 6));
  assert.equal(many.length, TRAIL_LIMIT);
});

test('the trail segments (Trip Group): tail, fade, gaps dashed, coarse and impossible points dropped', () => {
  const pts = [{lat: 50, lon: 10, t: T, acc: 4}, {lat: 50.0001, lon: 10, t: T + 10000, acc: 4},
    {lat: 50.0002, lon: 10, t: T + 200000, acc: 4}, // after a long gap
    {lat: 50.0003, lon: 10, t: T + 205000, acc: 80}, // coarse
    {lat: 51, lon: 10, t: T + 206000, acc: 4}]; // 110 km in a second
  const segs = trailSegments(pts, T + 210000, {tailMs: 30 * 60000, maxAcc: 30});
  assert.equal(segs.length, 2);
  assert.equal(segs[1].gap, true);
  assert.ok(segs[0].opacity <= segs[1].opacity, 'older parts fade');
  assert.equal(trailSegments(pts, T + 60 * 60000, {tailMs: 10 * 60000}).length, 0, 'out of the tail');
  assert.equal(trailSegments(pts, T + 210000, {tailMs: 0, fade: false}).every(s => s.opacity === 1), true, 'the whole game, no fading');
});

test('the trail settings are checked', () => {
  assert.deepEqual(cleanTrail({on: true, tail: 0, colour: '#2f9e44', width: 6, style: 'dotted', maxAcc: 15, fade: false}),
    {on: true, tail: 0, fade: false, colour: '#2f9e44', width: 6, style: 'dotted', maxAcc: 15});
  assert.equal(cleanTrail({tail: 5}).tail, 30);
});

test('the player marker: facing nose / beam / line and its colour (owner 2026-12-14), nose and blue by default', async () => {
  const {cleanMapSettings, ME_DIRS, ME_COLOURS} = await import('../public/player/mapdata.js');
  assert.deepEqual([...ME_DIRS], ['nose', 'beam', 'line']);
  const d = cleanMapSettings(null);
  assert.equal(d.dir, 'nose'); assert.equal(d.colour, 'blue');
  const s = cleanMapSettings({dir: 'line', colour: 'green'});
  assert.equal(s.dir, 'line'); assert.equal(s.colour, 'green');
  const bad = cleanMapSettings({dir: 'arrow', colour: 'red'});
  assert.equal(bad.dir, 'nose'); assert.equal(bad.colour, 'blue');
  assert.ok(Object.values(ME_COLOURS).every(c => /^#[0-9a-f]{6}$/.test(c)));
});

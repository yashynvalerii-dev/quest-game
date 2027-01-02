import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutOf, layoutText, cleanReports, LAYOUT} from '../public/player/layout.js';
import {freshCount, pointKind} from '../public/testers.js';
import {newGame, apply, viewOf} from '../public/engine/game.js';

const place = (lat, lon, r = 10) => ({kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 15, exitBufferPct: 15});
const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'Проба', settings: {scoring: 'none', mode: 'self'},
  nodes: [{id: 't', type: 'task', title: 't', checks: {need: 'all', list: [{kind: 'script'}]}}], edges: [],
  zones: [{id: 'stash', title: 'Тайник', place: place(52, 13), alternates: [{lat: 52.0005, lon: 13}]}, {id: 'b', title: 'Скрытая', place: place(52.002, 13)}],
  characters: [{id: 'npc', title: 'Торговец', place: place(52, 13.001), visible: true}],
  script: {code: 'onStart(function () { navigate("stash", "arrow", "cells"); });'}};

test('the layout carries the points, the goal, the moves with their reason and the way', () => {
  let t = 1, st = apply(quest, newGame(quest, 'p1'), {type: 'start', at: t}).state;
  const ev = e => { st = apply(quest, st, {...e, at: t += 3000}).state; };
  ev({type: 'gps', lat: 52.01, lon: 13, accuracy: 3});
  ev({type: 'relocate', target: 'stash', why: 'danger'});
  const lay = layoutOf(quest, st, viewOf(quest, st), [{lat: 52.01, lon: 13}, {lat: 52.009, lon: 13}]);
  const a = lay.zones.find(z => z.id === 'stash');
  assert.equal(a.moved, 1); assert.equal(a.why, 'danger'); assert.equal(a.lat, 52.0005); assert.equal(a.goal, true);
  assert.equal(lay.zones.find(z => z.id === 'b').shown, false);
  assert.equal(lay.chars[0].t, 'Торговец');
  assert.equal(lay.trail.length, 2); assert.equal(lay.me.lat, 52.01);
  assert.equal(pointKind(a), 'goal');
  assert.equal(pointKind({...a, goal: false}), 'moved');
});

test('the text stays under the rules limit, the way is thinned first', () => {
  const trail = Array.from({length: 5000}, (_, i) => ({lat: 50 + i / 1e5, lon: 11 + i / 1e5}));
  const lay = layoutOf(quest, newGame(quest, 'p1'), null, trail);
  assert.ok(lay.trail.length <= LAYOUT.trail + 1);
  const big = {...lay, zones: Array.from({length: 900}, (_, i) => ({id: `z${i}`, t: 'Длинное название точки для проверки', lat: 50, lon: 11, r: 10}))};
  assert.ok(layoutText(big).length <= LAYOUT.size);
});

test('the studio list: newest first, broken layouts tolerated, the counter of fresh ones', () => {
  const lay = JSON.stringify({v: 1, zones: [], chars: [], acts: [{steps: [{done: 'ok'}, {done: 'open'}]}], trail: []});
  const list = cleanReports([{id: 'r1', updatedAt: 100, layout: 'oops'}, {id: 'r2', updatedAt: 300, layout: lay, name: 'Вася'}]);
  assert.deepEqual(list.map(r => r.id), ['r2', 'r1']);
  assert.equal(list[1].layout, null);
  assert.equal(list[0].done, 1); assert.equal(list[0].of, 2);
  assert.equal(freshCount(list, 200), 1);
  assert.equal(freshCount(list, null), 2);
});

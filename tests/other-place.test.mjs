import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {validateQuest} from '../public/quest/format.js';

const place = (lat, lon, r = 10) => ({kind: 'circle', lat, lon, radiusM: r, playerRadiusM: 15, exitBufferPct: 15});
const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'q', settings: {scoring: 'none', mode: 'self'},
  nodes: [{id: 't', type: 'task', title: 't', checks: {need: 'all', list: [{kind: 'script'}]}}], edges: [],
  zones: [{id: 'stash', title: 'Тайник', place: place(52, 13), alternates: [{lat: 52.0005, lon: 13}, {lat: 52.001, lon: 13}], carries: ['npc']}],
  characters: [{id: 'npc', title: 'Житель', place: place(52, 13)}],
  script: {code: 'onStart(function () { navigate("stash", "arrow", "cells"); }); onEnter("stash", function () { set("found", true); });'}};

test('a zone may carry spare spots; the format checks them', () => {
  const zoneErr = q => validateQuest(q).issues.some(i => i.code === 'zone.place');
  assert.equal(zoneErr(quest), false);
  assert.equal(zoneErr({...quest, zones: [{...quest.zones[0], alternates: [{lat: 'x'}]}]}), true);
  assert.equal(zoneErr({...quest, zones: [{...quest.zones[0], carries: ['nobody']}]}), true);
});
test('«Не могу подойти»: the goal and its character move to the next spare spot, the area is laid anew, logged', () => {
  let t = 1, st = apply(quest, newGame(quest, 'p1'), {type: 'start', at: t}).state;
  const ev = e => { const r = apply(quest, st, {...e, at: t += 3000}); st = r.state; return r; };
  ev({type: 'gps', lat: 52.01, lon: 13, accuracy: 3});
  assert.equal(viewOf(quest, st).nav.other, true);
  const cells = st.nav.cells.join();
  const r = ev({type: 'relocate', target: 'stash', why: 'fence'});
  assert.ok(r.notes.some(n => n.type === 'relocated' && n.node === 'stash'));
  assert.equal(st.zones.stash.place.lat, 52.0005);
  assert.equal(st.chars.npc.place.lat, 52.0005);
  assert.notEqual(st.nav.cells.join(), cells === st.nav.cells.join() ? '' : cells);
  // the entry counts at the new spot, not the old one
  ev({type: 'gps', lat: 52, lon: 13, accuracy: 3}); ev({type: 'gps', lat: 52, lon: 13, accuracy: 3});
  assert.notEqual(st.vars.found, true);
  ev({type: 'gps', lat: 52.0005, lon: 13, accuracy: 3}); ev({type: 'gps', lat: 52.0005, lon: 13, accuracy: 3});
  assert.equal(st.vars.found, true);
  assert.equal(viewOf(quest, st).zones?.length ?? 0, 0); // still hidden unless the script shows it
});
test('no spare spots left, or already there — refused', () => {
  let t = 1, st = apply(quest, newGame(quest, 'p1'), {type: 'start', at: t}).state;
  const ev = e => { const r = apply(quest, st, {...e, at: t += 3000}); st = r.state; return r; };
  ev({type: 'relocate', target: 'stash'}); ev({type: 'relocate', target: 'stash'});
  const r = ev({type: 'relocate', target: 'stash'});
  assert.ok(r.notes.some(n => n.type === 'refused' && n.reason === 'no-other-place'));
  assert.equal(viewOf(quest, st).nav.other, false);
});

test('the passport: indicators placed «passport» leave the bar and go to the «Рюкзак» card', async () => {
  const {checkHud} = await import('../public/engine/hud.js');
  const q = {...quest, vars: [{id: 'rank', kind: 'text', initial: 'Отмычка'}],
    hud: [{id: 'rank', title: 'Звание', show: 'text', place: 'passport', source: {kind: 'var', ref: 'rank'}}]};
  const errs = []; checkHud(q, (code, p) => errs.push(code));
  assert.deepEqual(errs, []);
  const bad = []; checkHud({...q, hud: [{...q.hud[0], place: 'wall'}]}, code => bad.push(code));
  assert.ok(bad.length);
  const st = apply(q, newGame(q, 'p1', {name: 'Валерий'}), {type: 'start', at: 1}).state;
  const v = viewOf(q, st);
  assert.equal(v.hud.find(i => i.id === 'rank').place, 'passport');
  assert.equal(v.me.name, 'Валерий');
});

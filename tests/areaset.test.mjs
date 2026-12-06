// Менеджер участков (owner «Согласен» 2026-12-06 08:51): connected areas of a quest, the catalogue search.
import test from 'node:test';
import assert from 'node:assert/strict';
import {connectedIds, withArea, bboxKm2, searchAreas, areaAt, AREA_LIMIT} from '../public/map/areaset.js';

const A = (id, name, south = 50.9, west = 11) => ({id, name, bbox: {south, west, north: south + 0.01, east: west + 0.01}});
const cat = [A('erfurt-johannesplatz', 'Эрфурт, Йоханнесплатц'), A('forst-zinna', 'Форст-Цинна', 52), A('geraaue-0_55km2', 'Герауэ', 50.95, 11.02)];

test('connect / disconnect keeps order, no duplicates, a limit; the input is untouched', () => {
  const q0 = {id: 'q', settings: {contact: 'x'}};
  let q = withArea(withArea(q0, 'forst-zinna'), 'erfurt-johannesplatz');
  q = withArea(q, 'forst-zinna');
  assert.deepEqual(connectedIds(q), ['forst-zinna', 'erfurt-johannesplatz']);
  assert.equal(q.settings.contact, 'x');
  assert.deepEqual(connectedIds(q0), []);
  assert.deepEqual(connectedIds(withArea(q, 'forst-zinna', false)), ['erfurt-johannesplatz']);
  let many = q0;
  for (let i = 0; i < AREA_LIMIT + 5; i++) many = withArea(many, `a${i}`);
  assert.equal(connectedIds(many).length, AREA_LIMIT);
});

test('the catalogue: search by id, name and the organizer’s own name; connected first; km²; the area at a point', () => {
  assert.deepEqual(searchAreas(cat, 'цинна').map(a => a.id), ['forst-zinna']);
  assert.deepEqual(searchAreas(cat, 'JOHANNES').map(a => a.id), ['erfurt-johannesplatz']);
  assert.deepEqual(searchAreas(cat, 'эльф', {aliases: {'geraaue-0_55km2': 'Игра эльфов'}}).map(a => a.id), ['geraaue-0_55km2']);
  assert.equal(searchAreas(cat, '', {connected: ['geraaue-0_55km2']})[0].id, 'geraaue-0_55km2');
  assert.ok(Math.abs(bboxKm2(cat[0].bbox) - 0.78) < 0.02);
  assert.equal(areaAt(cat, {lat: 52.005, lon: 11.005}).id, 'forst-zinna');
  assert.equal(areaAt(cat, {lat: 10, lon: 10}), null);
});

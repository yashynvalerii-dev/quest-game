import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';

const place = (lat, lon) => ({kind: 'circle', lat, lon, radiusM: 10});
const quest = dialog => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'q', settings: {scoring: 'none', mode: 'self'},
  nodes: [{id: 't', type: 'task', title: 't', checks: {need: 'all', list: [{kind: 'script'}]}}], edges: [],
  zones: [{id: 'camp', title: 'Дом', place: place(52, 13.002)}],
  characters: [{id: 'npc', title: 'Житель', place: place(52, 13), visible: true, dialog}, {id: 'cur', title: 'Куратор', place: place(52, 13.002), dialog: 'Привет.'}],
  script: {code: 'function tell() { popup("m", "Записано"); }'}});
let at = 1;
function play(q) {
  let st = apply(q, newGame(q, 'p1'), {type: 'start', at: at++}).state;
  const ev = e => { const r = apply(q, st, {...e, at: at += 3000}); st = r.state; return r; };
  ev({type: 'gps', lat: 52, lon: 13, accuracy: 3}); ev({type: 'gps', lat: 52, lon: 13, accuracy: 3});
  ev({type: 'command', obj: 'npc', command: 'talk'});
  return {ev, get st() { return st; }, view: () => viewOf(q, st)};
}

test('the last answer with nothing after it closes the talk (no «Закончить разговор»)', () => {
  const g = play(quest('Дом у дороги.\n+ [Понял] -> END\n+ [Ещё раз] Дом у дороги, говорю.\n    -> END'));
  g.ev({type: 'talk-choice', option: 0});
  assert.equal(g.view().talk, null);
  const h = play(quest('Дом у дороги.\n+ [Понял] -> END\n+ [Ещё раз] Дом у дороги, говорю.\n    -> END'));
  h.ev({type: 'talk-choice', option: 1});
  assert.ok(h.view().talk?.ended, 'lines after the answer stay to be read');
});
test('showOnMap from a dialogue closes it and asks the phone to open the map once', () => {
  const g = play(quest('Его дом — у дороги.\n+ [🗺 Покажи на карте]\n    ~ showOnMap("cur")\n    -> END\n+ [Понял, сам найду] -> END'));
  const r = g.ev({type: 'talk-choice', option: 0});
  assert.equal(g.view().talk, null);
  assert.equal(g.view().mapAsk, 'cur');
  assert.ok(r.notes.some(n => n.type === 'dialog-ended'));
  g.ev({type: 'map-ask-done'});
  assert.equal(g.view().mapAsk, null);
});
test('showOnMap outside a dialogue is a script error', () => {
  const q = {...quest('x'), script: {code: 'onStart(function () { showOnMap("camp"); });'}};
  const r = apply(q, newGame(q, 'p1'), {type: 'start', at: 1});
  assert.ok(r.notes.some(n => n.type === 'script-error' && /showOnMap/.test(n.message)));
});
test('a message sent during a talk waits: the talk stays on screen, the message comes after', () => {
  const g = play(quest('Сейчас запишу.\n~ tell()\nГотово.\n+ [Спасибо] -> END'));
  assert.ok(g.view().talk);
  assert.equal(g.view().popups.length, 1); // queued in the state; the screen shows the talk first
  g.ev({type: 'talk-choice', option: 0});
  assert.equal(g.view().talk, null);
  assert.equal(g.view().popups.length, 1);
});

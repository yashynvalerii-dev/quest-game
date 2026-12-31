import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';

const quest = {format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'q', settings: {scoring: 'none', mode: 'self'},
  nodes: [{id: 't', type: 'task', title: 't', checks: {need: 'all', list: [{kind: 'script'}]}}], edges: [],
  zones: [{id: 'camp', title: 'Дом', place: {kind: 'circle', lat: 52, lon: 13, radiusM: 10}}],
  characters: [{id: 'npc', title: 'Житель', place: {kind: 'circle', lat: 52, lon: 13.001, radiusM: 10}}],
  script: {code: 'onStart(function () { popup("a", "Дом тут", {map: "camp"}); popup("b", "Без карты"); });'}};
const start = q => apply(q, newGame(q, 'p1'), {type: 'start', at: 1}).state;

test('a message may carry a place to show on the map (D-112)', () => {
  const v = viewOf(quest, start(quest));
  assert.equal(v.popups.find(m => m.name === 'a').map, 'camp');
  assert.equal(v.popups.find(m => m.name === 'b').map, undefined);
});
test('an unknown place is the script error, not a dead button', () => {
  const q = {...quest, script: {code: 'onStart(function () { popup("a", "x", {map: "nowhere"}); });'}};
  const r = apply(q, newGame(q, 'p1'), {type: 'start', at: 1});
  assert.ok((r.notes || []).some(n => n.type === 'script-error' && /nowhere/.test(n.message)));
  assert.equal(viewOf(q, r.state).popups.length, 0);
});

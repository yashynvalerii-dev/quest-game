// D-050: the quest's mini-games as data (a data asset, as ScriptableObject / Data Assets): the logic calls them by
// id; title, rules and colours reach the player's overlay; colours go to the puzzle the collection's own way.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {logicFindings} from '../public/editor/analyze.js';
import {validateQuest} from '../public/quest/format.js';
import {minigameUrl} from '../public/engine/minigames.js';
import {idOptions} from '../public/editor/code-assist.js';

const HACK = {id: 'hack', kind: 'net', title: 'Восстанови контур стабилизатора', params: '3x3', rules: 'Замкни контур.',
  colours: {bg: '#203040', wire: '#ffffff', lit: '#ffaa00'}};
const quest = (code, minigames = [HACK]) => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-mp', title: 'm', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'door', kind: 'text', initial: ''}], participants: [], nodes: [], edges: [],
  zones: [], items: [], characters: [], minigames, script: {code}});
const T = Date.UTC(2026, 0, 3, 10, 0);
function play(q, events = []) {
  let st = newGame(q, 'p'); let t = T;
  st = apply(q, st, {type: 'start', at: t}).state;
  for (const ev of events) st = apply(q, st, {...ev, at: (t += 1000)}).state;
  return {st, view: viewOf(q, st)};
}

test('a mini-game of the list: kind, difficulty, title, rules and colours by id', () => {
  const {view} = play(quest(`onStart(function () { minigame("взлом", "hack"); });`));
  assert.equal(view.mini.kind, 'net');
  assert.equal(view.mini.params, '3x3');
  assert.equal(view.mini.title, HACK.title);
  assert.equal(view.mini.rules, HACK.rules);
  assert.deepEqual(view.mini.colours, HACK.colours);
  // the third argument overrides the difficulty for this call only (owner's addition to D-050)
  assert.equal(play(quest(`onStart(function () { minigame("взлом", "hack", "7x7"); });`)).view.mini.params, '7x7');
  // a bare kind still works and has no look of its own
  const bare = play(quest(`onStart(function () { minigame("взлом", "net"); });`)).view.mini;
  assert.equal(bare.title, null); assert.equal(bare.colours, null);
});

test('edits of the settings reach a mini-game already open (the look is read by id)', () => {
  const q = quest(`onStart(function () { minigame("взлом", "hack"); });`);
  const {st} = play(q);
  const q2 = {...q, minigames: [{...HACK, title: 'Соедини руны'}]};
  assert.equal(viewOf(q2, st).mini.title, 'Соедини руны');
});

test('colours go to the puzzle as its own palette override, with the derived border and locked tiles', () => {
  const {view} = play(quest(`onStart(function () { minigame("взлом", "hack"); });`));
  const url = minigameUrl(view.mini);
  assert.match(url, /[?&]col=0:203040,1:182430,2:101820,3:ffffff,5:ffaa00#/);
  assert.ok(!minigameUrl({kind: 'net', params: '5x5', seed: '1', colours: {bg: 'red'}}).includes('col='), 'only #rrggbb');
});

test('format: ids, fields, colours; an unknown id is an error of the analyzer', () => {
  assert.equal(validateQuest(quest('')).errors?.filter?.(e => String(e.code).startsWith('minigame')).length ?? 0, 0);
  const codes = q => JSON.stringify(validateQuest(q));
  assert.match(codes(quest('', [{...HACK, colours: {bg: 'blue'}}])), /minigame\.fields/);
  assert.match(codes(quest('', [{...HACK, params: '5x5;drop'}])), /minigame\.fields/);
  assert.match(codes(quest('', [{...HACK, id: 'net'}])), /minigame\.id/);
  assert.match(codes(quest('', [HACK, HACK])), /minigame\.id/);
  assert.match(codes(quest('', [{...HACK, kind: 'chess'}])), /minigame\.fields/);
  const bad = logicFindings(quest(''), `onStart(function () { minigame("взлом", "nope"); });`);
  assert.ok(bad.some(f => f.code === 'an.no-minigame'));
  const good = logicFindings(quest(''), `onStart(function () { minigame("взлом", "hack"); });`);
  assert.ok(!good.some(f => f.code === 'an.no-minigame'));
});

test('the code editor offers the quest\'s mini-games for the second argument', () => {
  const ids = idOptions(quest(''), k => k, ['minigame']).map(o => o.label);
  assert.deepEqual(ids, ['hack']);
});

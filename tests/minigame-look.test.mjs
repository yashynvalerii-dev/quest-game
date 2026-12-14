// D-050 доп. (owner 14.12): the look of one launch from the script — colours, title, rules over the quest's card; unnamed
// fields stay as the card; a bad colour is an error; one card serves several looks without copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {lookOverride, minigameUrl} from '../public/engine/minigames.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const quest = code => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q-ml', title: 'ml', status: 'draft',
  settings: {scoring: 'none', mode: 'self', contact: 'x'}, vars: [{id: 'c', kind: 'text', initial: '#ff0000'}], participants: [], nodes: [], edges: [],
  minigames: [{id: 'mini1', kind: 'net', title: 'Контур', rules: 'Соедини всё.', colours: {bg: '#101010', wire: '#202020'}}],
  script: {code}});
function play(code) {
  const q = quest(code);
  const r = apply(q, newGame(q, 'p'), {type: 'start', at: T});
  return {st: r.state, notes: r.notes, view: viewOf(q, r.state)};
}

test('named fields win, the rest stays as the card', () => {
  const r = play(`onStart(function () { minigame("m", "mini1", "", {colours: {wire: get("c"), lit: "#00FF00"}, title: "Руны"}); });`);
  assert.deepEqual(r.view.mini.colours, {bg: '#101010', wire: '#ff0000', lit: '#00ff00'});
  assert.equal(r.view.mini.title, 'Руны');
  assert.equal(r.view.mini.rules, 'Соедини всё.');
  assert.match(minigameUrl(r.view.mini), /colour|COLOUR|ff0000/i);
});

test('one card, two looks: no copies of the card', () => {
  const a = play(`onStart(function () { minigame("m", "mini1", "", {colours: {bg: "#000080"}}); });`);
  const b = play(`onStart(function () { minigame("m", "mini1", "", {colours: {bg: "#800000"}, rules: "Другие правила"}); });`);
  assert.equal(a.view.mini.colours.bg, '#000080');
  assert.equal(b.view.mini.colours.bg, '#800000');
  assert.equal(b.view.mini.rules, 'Другие правила');
  assert.equal(a.view.mini.title, 'Контур');
});

test('without a look the card is as before; a built-in kind takes a look too', () => {
  let r = play(`onStart(function () { minigame("m", "mini1"); });`);
  assert.deepEqual(r.view.mini.colours, {bg: '#101010', wire: '#202020'});
  r = play(`onStart(function () { minigame("m", "net", "", {title: "Сеть", colours: {lit: "#abcdef"}}); });`);
  assert.equal(r.view.mini.title, 'Сеть');
  assert.deepEqual(r.view.mini.colours, {lit: '#abcdef'});
});

test('a bad colour or an unknown colour is an error; empty fields are ignored', () => {
  assert.throws(() => lookOverride({colours: {wire: 'green'}}), /#rrggbb/);
  assert.throws(() => lookOverride({colours: {sky: '#000000'}}), /no colour/);
  assert.equal(lookOverride({colours: {wire: ''}, title: '  '}), null);
  const r = play(`onStart(function () { minigame("m", "mini1", "", {colours: {wire: "red"}}); });`);
  assert.equal(r.st.mini ?? null, null);
  assert.ok(r.notes.some(n => /#rrggbb/.test(JSON.stringify(n))));
});

test('the leave rule and the look live together in one options object', () => {
  const r = play(`onStart(function () { minigame("m", "mini1", "", {leave: "warn", seconds: 30, colours: {bg: "#111111"}}); });`);
  assert.equal(r.view.mini.colours.bg, '#111111');
});

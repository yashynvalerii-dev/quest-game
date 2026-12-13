// D-055: the invitation to act — a counter on «Сейчас» (unread badge), tappable places on the map, the scenarist's
// switch (editor flag, enableInvite / disableInvite), hidden things never invite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf} from '../public/engine/game.js';
import {invitesOf, badgeStep, badgeText, spotsOf, waitingQuestions, EMPTY_BADGE} from '../public/player/invites.js';
import {logicFindings} from '../public/editor/analyze.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code = '', zone = {}, extra = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-inv', title: 'inv', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'door', title: 'Дверь', place: Z, visible: true, icon: '🚪', text: 'Тяжёлая дверь.', commands: [{id: 'hack', title: 'Взломать'}], ...zone},
    {id: 'quiet', title: 'Тишина', place: {...Z, lat: 50.02}, visible: true, text: 'Ветер.', invite: false}],
  script: {code},
  ...extra,
});
function play(q, steps) {
  let st = newGame(q, 'p');
  for (const [ms, ev] of steps) st = apply(q, st, {...ev, at: T + ms}).state;
  return {st, view: viewOf(q, st)};
}
const gps = (lat, lon) => ({type: 'gps', lat, lon, accuracy: 3});
const walk = (from, lat) => [0, 1, 2, 3].map(i => [from + i * 1000, gps(lat, 10.0)]);

test('entering a shown zone with a card invites; outside nothing', () => {
  const q = quest();
  assert.deepEqual(invitesOf(play(q, [[0, {type: 'start'}]]).view), []);
  const {view} = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0001)]);
  assert.deepEqual(invitesOf(view), ['zone:door']);
  assert.equal(view.zones.find(z => z.id === 'door').card, true);
});

test('a zone with invite:false (the editor flag) never invites, but its card stays', () => {
  const q = quest();
  const {view} = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0201)]);
  assert.ok(view.near.some(n => n.id === 'quiet'), 'the card is still there');
  assert.deepEqual(invitesOf(view), []);
  assert.equal(spotsOf(view).some(s => s.key === 'zone:quiet'), false);
});

test('a hidden zone never invites and has no map spot', () => {
  const q = quest('', {visible: false});
  const {view} = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0001)]);
  assert.deepEqual(invitesOf(view), []);
  assert.deepEqual(spotsOf(view), []);
});

test('enableInvite / disableInvite from the scenario win over the flag', () => {
  const q = quest('onStart(function () { disableInvite("door"); enableInvite("quiet"); });');
  let r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0001)]);
  assert.deepEqual(invitesOf(r.view), []);
  r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0201)]);
  assert.deepEqual(invitesOf(r.view), ['zone:quiet']);
});

test('enableInvite of an unknown id is a script error, and the analyzer says so', () => {
  const q = quest('onStart(function () { enableInvite("nope"); });');
  const st = newGame(q, 'p');
  const r = apply(q, st, {type: 'start', at: T});
  assert.ok(r.notes.some(n => n.type === 'script-error'));
  assert.ok(logicFindings(q, q.script.code).some(f => f.code === 'an.no-invite'));
});

test('the format accepts invite on zones and characters, only as a boolean', () => {
  assert.equal(validateQuest(quest()).ok, true);
  assert.equal(validateQuest(quest('', {invite: 'yes'})).ok, false);
});

test('a character with a dialog or buttons invites when near; its spot is on the map', () => {
  const q = quest('', {}, {characters: [{id: 'npc', title: 'Жмот', icon: '🧔', place: {...Z, lat: 50.04}, commands: [{id: 'talk', title: 'Поговорить'}]}]});
  let r = play(q, [[0, {type: 'start'}]]);
  const spot = spotsOf(r.view).find(s => s.key === 'char:npc');
  assert.equal(spot.ready, false); assert.equal(spot.icon, '🧔');
  r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0401)]);
  assert.deepEqual(invitesOf(r.view), ['char:npc']);
  assert.equal(spotsOf(r.view).find(s => s.key === 'char:npc').ready, true);
});

test('the counter: new ones count, «Сейчас» clears it, a gone one leaves, a return invites again', () => {
  let s = badgeStep(EMPTY_BADGE, ['zone:a'], false);
  assert.equal(s.count, 1); assert.deepEqual(s.added, ['zone:a']);
  s = badgeStep(s.state, ['zone:a'], false);
  assert.equal(s.count, 1); assert.deepEqual(s.added, [], 'no second buzz for the same invitation');
  s = badgeStep(s.state, ['zone:a', 'char:b'], false);
  assert.equal(s.count, 2); assert.deepEqual(s.added, ['char:b']);
  s = badgeStep(s.state, ['zone:a', 'char:b'], true);
  assert.equal(s.count, 0, 'opened «Сейчас» — read');
  s = badgeStep(s.state, ['zone:a', 'char:b'], false);
  assert.equal(s.count, 0, 'still read after leaving the tab');
  s = badgeStep(s.state, ['char:b'], false);
  assert.equal(s.count, 0);
  s = badgeStep(s.state, ['char:b', 'zone:a'], false);
  assert.equal(s.count, 1, 'came back to the zone — a new invitation'); assert.deepEqual(s.added, ['zone:a']);
  s = badgeStep(s.state, ['char:b'], false);
  assert.equal(s.count, 0, 'an unseen invitation that is gone leaves the counter');
});

test('the counter text is a number or «9+»', () => {
  assert.equal(badgeText(0), ''); assert.equal(badgeText(1), '1'); assert.equal(badgeText(9), '9'); assert.equal(badgeText(12), '9+');
});

test('a task spot only where the map shows the task place; ready when inside', () => {
  const q = quest();
  q.nodes[0].place = {...Z, lat: 50.06};
  q.nodes[0].checks = {need: 'all', list: [{kind: 'gps', confirm: 'Я на месте'}]};
  let r = play(q, [[0, {type: 'start'}]]);
  assert.equal(spotsOf(r.view).some(s => s.key === 'task:t1'), false, 'not shown → no spot (never reveals a place)');
  assert.equal(spotsOf(r.view, ['t1']).find(s => s.key === 'task:t1').ready, false);
  r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0601)]);
  assert.ok(invitesOf(r.view).includes('task:t1'));
});

test('no invitations after the game ended', () => {
  assert.deepEqual(invitesOf({ended: {}, near: [{kind: 'zone', id: 'x'}]}), []);
});

// D-064: a question of the scenario (ask() from onEnter of a zone with no card) invites too — once per open id
test('an ask() from a zone with no card counts once; the same id again adds nothing; hidden zones get no spot', () => {
  const q = quest(`onEnter("quiet", function () { ask("search", "Обыскать тайник?", ["Да", "Позже"]); });
onEnter("door", function () { ask("search", "Обыскать тайник?", ["Да", "Позже"]); });`, {visible: false});
  let r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0201)]);
  assert.deepEqual(invitesOf(r.view), ['ask:search']);
  let s = badgeStep(EMPTY_BADGE, invitesOf(r.view), false);
  assert.equal(s.count, 1); assert.deepEqual(s.added, ['ask:search']);
  assert.deepEqual(waitingQuestions(r.view, s.state.unseen).map(x => x.text), ['Обыскать тайник?']);
  // walking to the hidden door asks the same id again: still one, no second buzz, no spot for the hidden zone
  r = play(q, [[0, {type: 'start'}], ...walk(1000, 50.0201), ...walk(6000, 50.0001)]);
  s = badgeStep(s.state, invitesOf(r.view), false);
  assert.equal(s.count, 1); assert.deepEqual(s.added, []);
  assert.equal(spotsOf(r.view).some(x => x.key === 'zone:door'), false);
  // «Сейчас» opened: the counter is out, the question stays until answered
  s = badgeStep(s.state, invitesOf(r.view), true);
  assert.equal(s.count, 0);
  assert.equal(r.view.asks.length, 1);
  assert.deepEqual(waitingQuestions(r.view, s.state.unseen), []);
});

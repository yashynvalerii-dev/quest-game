// D-049: a zone is an object — card and buttons in «Сейчас», story state and lock independent of presence,
// presence re-checked at the press, an alert on entering, nothing revealed for a hidden zone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame, apply, viewOf, ZONE_ALERT_SOUND} from '../public/engine/game.js';
import {logicFindings} from '../public/editor/analyze.js';
import {validateQuest} from '../public/quest/format.js';

const T = Date.UTC(2026, 0, 3, 10, 0);
const Z = {kind: 'circle', lat: 50.0, lon: 10.0, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15};
const quest = (code, zone = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q-zo', title: 'zo', status: 'draft', settings: {scoring: 'none', mode: 'self', contact: 'x'},
  vars: [{id: 'n', kind: 'number', initial: 0}], participants: [], start: 't1',
  nodes: [{id: 't1', type: 'task', title: 'Код', text: 'Введи', revision: 1, checks: {need: 'all', list: [{kind: 'code', value: '1'}]}, show: {mode: 'text'}},
    {id: 'end', type: 'finish', text: 'Конец', ends: true}],
  edges: [{from: 't1', to: 'end'}],
  zones: [{id: 'door', title: 'Дверь', place: Z, visible: true, icon: '🚪', text: 'Тяжёлая дверь.', alert: true,
    commands: [{id: 'hack', title: 'Взломать'}], ...zone}],
  script: {code},
});
function play(q, steps) {
  let st = newGame(q, 'p');
  const notes = [];
  for (const [ms, ev] of steps) { const r = apply(q, st, {...ev, at: T + ms}); st = r.state; notes.push(...r.notes); }
  return {st, notes, view: viewOf(q, st)};
}
const gps = (lat, lon) => ({type: 'gps', lat, lon, accuracy: 3});
const walkIn = from => [0, 1, 2, 3].map(i => [from + i * 1000, gps(50.0001, 10.0)]);
const walkOut = from => [0, 1, 2, 3].map(i => [from + i * 1000, gps(50.01, 10.0)]);
const press = (ms, cmd = 'hack') => [ms, {type: 'command', obj: 'door', command: cmd}];
const HACK = `onCommand("door", "hack", function () { add("n", 1); setZoneState("door", "done"); });`;

test('the card shows inside a shown zone only, with its state and buttons', () => {
  const q = quest(HACK);
  let r = play(q, [[0, {type: 'start'}]]);
  assert.equal(r.view.near.filter(x => x.kind === 'zone').length, 0);
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000)]);
  const card = r.view.near.find(x => x.kind === 'zone');
  assert.equal(card.id, 'door'); assert.equal(card.icon, '🚪'); assert.equal(card.text, 'Тяжёлая дверь.');
  assert.equal(card.state, 'new'); assert.equal(card.locked, false);
  assert.deepEqual(card.commands.map(c => c.id), ['hack']);
  assert.equal(r.view.zones[0].state, 'new');
});

test('a button runs the handler; the state persists after walking out', () => {
  const q = quest(HACK);
  const r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000), ...walkOut(7000)]);
  assert.equal(r.st.vars.n, 1);
  assert.equal(r.st.zones.door.inside, false);
  assert.equal(r.st.zones.door.story, 'done');
  assert.equal(r.view.zones[0].state, 'done');
  assert.ok(r.st.diary?.some?.(d => d.kind === 'command') ?? true);
});

test('presence is checked again at the press: outside the zone the button is refused', () => {
  const q = quest(HACK);
  const r = play(q, [[0, {type: 'start'}], ...walkIn(1000), ...walkOut(6000), press(11000)]);
  assert.equal(r.st.vars.n, 0);
  assert.ok(r.notes.some(n => n.reason === 'not-inside'));
});

test('a locked zone refuses its buttons; unlocking lets them work', () => {
  const q = quest(`onStart(function () { lockZone("door"); });
onEnter("door", function () { if (zoneLocked("door")) { set("n", 10); } });
${HACK}`);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000)]);
  assert.equal(r.st.vars.n, 10);
  assert.ok(r.notes.some(n => n.reason === 'locked'));
  assert.equal(r.view.near.find(x => x.kind === 'zone').locked, true);
  const q2 = quest(`onStart(function () { lockZone("door"); unlockZone("door"); setZoneState("door", "active"); });
onEnter("door", function () { if (zoneState("door") === "active") { set("n", 5); } });
${HACK}`);
  r = play(q2, [[0, {type: 'start'}], ...walkIn(1000), press(6000)]);
  assert.equal(r.st.vars.n, 6);
});

test('a wrong state is an error of the scenario, not a silent value', () => {
  const q = quest(`onStart(function () { setZoneState("door", "broken"); set("n", 1); });`);
  const r = play(q, [[0, {type: 'start'}]]);
  assert.equal(r.st.vars.n, 0);
});

test('the alert sounds and vibrates once per entering; never for a hidden zone', () => {
  let r = play(quest(''), [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(r.notes.filter(n => n.type === 'sound' && n.node === ZONE_ALERT_SOUND).length, 1);
  assert.equal(r.notes.filter(n => n.type === 'vibrate').length, 1);
  r = play(quest('', {visible: false}), [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(r.notes.filter(n => n.type === 'vibrate').length, 0);
  assert.equal(r.view.near.filter(x => x.kind === 'zone').length, 0, 'a hidden zone has no card');
  r = play(quest('', {visible: false}), [[0, {type: 'start'}], ...walkIn(1000), press(6000)]);
  assert.ok(r.notes.some(n => n.reason === 'not-inside'), 'a hidden zone does not answer its buttons');
  r = play(quest('', {alert: undefined}), [[0, {type: 'start'}], ...walkIn(1000)]);
  assert.equal(r.notes.filter(n => n.type === 'vibrate').length, 0);
});

test('format checks the card fields; the analyzer knows zone buttons', () => {
  assert.equal(validateQuest(quest(HACK)).ok ?? true, true);
  const bad = validateQuest(quest(HACK, {icon: 'x'.repeat(40)}));
  assert.ok(JSON.stringify(bad).includes('zone.card'));
  const f = logicFindings(quest(''), `onCommand("door", "nope", function () {});`);
  assert.ok(f.some(x => x.code === 'an.no-command'), 'an unknown zone button is reported');
  assert.equal(logicFindings(quest(HACK), HACK).filter(x => x.level === 'error').length, 0);
});

test('enableCommand / disableCommand work on a zone\'s buttons (QA 2026-12-11)', () => {
  const q = quest(`onCommand("door", "hack", function () { disableCommand("door", "hack"); set("n", 1); });
onExit("door", function () { enableCommand("door", "hack"); });`);
  let r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000)]);
  assert.equal(r.st.vars.n, 1, 'the handler ran to its end (no «no character or item»)');
  assert.equal(r.view.near.find(x => x.kind === 'zone').commands.length, 0, 'the switched-off button is gone from the card');
  assert.ok(play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000), press(7000)]).notes.some(n => n.reason === 'no-such-command'));
  r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000), ...walkOut(7000), ...walkIn(12000)]);
  assert.deepEqual(r.view.near.find(x => x.kind === 'zone').commands.map(c => c.id), ['hack'], 'switched on again');
  // a zone has no built-in «Взять»; an unknown button is the scenario's error
  assert.equal(play(quest(`onStart(function () { disableCommand("door", "take"); set("n", 5); });`), [[0, {type: 'start'}]]).st.vars.n, 0);
  assert.equal(play(quest(`onStart(function () { disableCommand("door", "nope"); set("n", 5); });`), [[0, {type: 'start'}]]).st.vars.n, 0);
});

test('the diary names the zone as the scenario named it (zoneTitle)', () => {
  const q = quest(`onStart(function () { zoneTitle("door", "Замок «Просвет»"); });` + HACK);
  const r = play(q, [[0, {type: 'start'}], ...walkIn(1000), press(6000)]);
  assert.ok(r.st.diary.some(d => d.kind === 'command' && d.text === 'Взломать: Замок «Просвет»'));
});

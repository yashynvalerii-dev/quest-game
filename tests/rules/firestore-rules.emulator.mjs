// firestore.rules on the local Firestore emulator (CI job "firestore-rules"; free, no project access, no secrets).
// Run: npx firebase emulators:exec --only firestore --project demo-quest-game "node tests/rules/firestore-rules.emulator.mjs"
// Fake addresses only.
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, limit, serverTimestamp} from 'firebase/firestore';

const OWNER = 'organizer@example.test';
const env = await initializeTestEnvironment({
  projectId: 'demo-quest-game',
  firestore: {rules: readFileSync('firestore.rules', 'utf8')},
});
await env.withSecurityRulesDisabled(async c => {
  await setDoc(doc(c.firestore(), 'access', 'owner'), {email: OWNER});
});

const as = (uid, email, extra = {}) =>
  env.authenticatedContext(uid, {email, email_verified: true, firebase: {sign_in_provider: 'google.com'}, ...extra}).firestore();
const organizer = as('U1', OWNER);
const stranger = as('U2', 'someone@example.test');
const unverified = as('U1', OWNER, {email_verified: false});
const password = as('U1', OWNER, {firebase: {sign_in_provider: 'password'}});
const guest = env.authenticatedContext('G1', {firebase: {sign_in_provider: 'anonymous'}}).firestore();
const nobody = env.unauthenticatedContext().firestore();

const quest = (uid, o = {}) => ({
  format: 'quest-game/scenario', formatVersion: 2, id: 'q1', title: 'Прогулка', status: 'draft',
  participants: [], start: 'end', nodes: [{id: 'end', type: 'finish', text: 'Готово'}], edges: [], ownerUid: uid, ...o,
});

// The owner record stays console-only, even for the organizer.
await assertFails(getDoc(doc(organizer, 'access', 'owner')));
await assertFails(setDoc(doc(organizer, 'access', 'owner'), {email: 'x@example.test'}));

// The organizer check of the page: listing quests from the server.
await assertSucceeds(getDocs(query(collection(organizer, 'quests'), limit(1))));
for (const db of [stranger, unverified, password, guest, nobody]) {
  await assertFails(getDocs(query(collection(db, 'quests'), limit(1))));
}

// Writing quests: organizer only, valid shape only.
for (const db of [stranger, unverified, password, guest, nobody]) await assertFails(setDoc(doc(db, 'quests', 'q1'), quest('U1')));
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1')));
await assertSucceeds(getDoc(doc(organizer, 'quests', 'q1')));
await assertFails(getDoc(doc(stranger, 'quests', 'q1')));
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {settings: {scoring: 'none', contact: ''}, vars: []})));
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {names: [{osm: 'way/1', name: 'Хранилище'}], labels: [{lat: 1, lon: 2, text: 'вход'}]})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {names: 'oops'})));
// the scenario script (2026-11-29): code + blocks; nested arrays are wrapped by public/quest/store.js
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {code: "onStart(function () { say('x'); });", blocks: {blocks: {languageVersion: 0}}}})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {code: 'x'.repeat(50001)}})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {code: 'x', evil: true}})));
// «Вести квест кодом» (SCENARIO_LANGUAGE §34): mode 'code' saves; any other mode is refused
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {mode: 'code', code: "onStart(function () { say('x'); });"}})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {mode: 'blocks', code: 'x'}})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {mode: true, code: 'x'}})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: 'x'})));
// K2 items (2026-11-29)
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {items: [{id: 'key', title: 'Ключ', icon: '🗝️', props: {weight: 0.1}, start: {where: 'nowhere'}}]})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {items: 'oops'})));
// K3 zones (2026-11-30)
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {zones: [{id: 'z1', title: 'Лес', place: {kind: 'circle', lat: 1, lon: 2, radiusM: 50, playerRadiusM: 10, exitBufferPct: 15}}]})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {zones: 'oops'})));
// D-050 mini-games of the quest (2026-12-11)
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {minigames: [{id: 'hack', kind: 'net', title: 'Взлом'}]})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {minigames: 'oops'})));
// K4 characters (2026-11-30)
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {characters: [{id: 'trader', title: 'Торговец', place: {kind: 'circle', lat: 1, lon: 2, radiusM: 20, playerRadiusM: 10, exitBufferPct: 15}, commands: [{id: 'talk', title: 'Поговорить'}]}]})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {characters: 'oops'})));
// Free Play (2026-12-05): an empty world — no start, no nodes
{ const {start, ...noStart} = quest('U1'); await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), {...noStart, nodes: [], edges: []})); }
// QER-006 (2026-12-02): Blockly blocks stored as one JSON string inside a map
await assertSucceeds(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {script: {code: 'x', blocks: {json: '{"blocks":{}}'}}})));
// The scenarist's link (2026-12-05): read by id without sign-in, never listed, written by the organizer only
const TK = 'Abcdefghijkmnopqrstuvwxy';
await assertSucceeds(setDoc(doc(organizer, 'shared', `${TK}--q1`), {questId: 'q1', title: 'Q', text: '# report', at: 'x', ownerUid: 'U1'}));
await assertSucceeds(getDoc(doc(nobody, 'shared', `${TK}--q1`)));
await assertFails(getDocs(query(collection(nobody, 'shared'), limit(1))));
await assertFails(setDoc(doc(stranger, 'shared', `${TK}--q1`), {questId: 'q1', title: 'Q', text: 'x', at: 'x', ownerUid: 'U2'}));
await assertFails(setDoc(doc(organizer, 'shared', 'short--q1'), {questId: 'q1', title: 'Q', text: 'x', at: 'x', ownerUid: 'U1'}));
// K5 library (2026-11-30)
const recipe = (uid, extra = {}) => ({format: 'quest-game/recipe', v: 1, id: 'r-trader-ab', title: 'Торговец', icon: '🧙', universe: 'fantasy', text: '',
  version: 1, name: 'trade', params: ['npc'], blocks: {type: 'procedures_defnoreturn', fields: {NAME: 'trade'}}, ownerUid: uid, ...extra});
await assertSucceeds(setDoc(doc(organizer, 'library', 'r-trader-ab'), recipe('U1')));
await assertFails(setDoc(doc(organizer, 'library', 'r-trader-ab'), recipe('U1', {hack: true})));
await assertFails(setDoc(doc(organizer, 'library', 'bad id'), recipe('U1')));
await assertFails(getDocs(query(collection(stranger, 'library'), limit(1))));
await assertFails(setDoc(doc(stranger, 'library', 'r-trader-ab'), recipe('U2')));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {formatVersion: 1})));             // old formats: no
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {formatVersion: 3})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {formatVersion: 2, settings: 'x'})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {status: 'running'})));
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U2')));            // ownerUid must be the writer
await assertFails(setDoc(doc(organizer, 'quests', 'q2'), quest('U1')));            // id must match the document
await assertFails(setDoc(doc(organizer, 'quests', 'q1'), quest('U1', {extra: 1}))); // no unknown fields
await assertFails(setDoc(doc(organizer, 'quests', 'Q 1'), quest('U1', {id: 'Q 1'})));
await assertFails(deleteDoc(doc(stranger, 'quests', 'q1')));
await assertSucceeds(deleteDoc(doc(organizer, 'quests', 'q1')));

// Lab run reports: organizer only, fixed shape.
const run = (uid, o = {}) => ({questId: 'q1', title: 'Прогулка', report: {players: []}, ownerUid: uid, ...o});
for (const db of [stranger, unverified, password, guest, nobody]) await assertFails(setDoc(doc(db, 'labRuns', 'q1'), run('U1')));
await assertSucceeds(setDoc(doc(organizer, 'labRuns', 'q1'), run('U1')));
await assertSucceeds(getDoc(doc(organizer, 'labRuns', 'q1')));
await assertFails(getDoc(doc(stranger, 'labRuns', 'q1')));
await assertFails(setDoc(doc(organizer, 'labRuns', 'q2'), run('U1')));             // questId must match
await assertFails(setDoc(doc(organizer, 'labRuns', 'q1'), run('U1', {extra: 1})));
await assertFails(setDoc(doc(organizer, 'labRuns', 'q1'), run('U2')));

// Field reports of playthroughs (D-089): any signed-in player writes their own, nobody but the organizer reads.
const R = '0b6f7c1e-4a2d-4c3b-9e8f-1a2b3c4d5e6f';
const rep = (uid, o = {}) => ({uid, code: 'VYW49A', questId: 'q1', title: 'Эхо', name: 'Игрок', version: 'v0.99.9', startedAt: 1,
  md: '# отчёт', kml: '<kml/>', updatedAt: serverTimestamp(), ...o});
await assertSucceeds(setDoc(doc(guest, 'testReports', R), rep('G1')));
await assertSucceeds(setDoc(doc(guest, 'testReports', R), rep('G1', {md: '# отчёт, дальше'})));  // overwritten
await assertFails(getDoc(doc(guest, 'testReports', R)));                                        // the player does not read
await assertFails(getDocs(query(collection(guest, 'testReports'), limit(1))));
const guest2 = env.authenticatedContext('G2', {firebase: {sign_in_provider: 'anonymous'}}).firestore();
await assertFails(setDoc(doc(guest2, 'testReports', R), rep('G2')));                            // someone else's report
await assertFails(setDoc(doc(guest2, 'testReports', R), rep('G1')));
await assertFails(setDoc(doc(nobody, 'testReports', R), rep('G1')));
await assertFails(setDoc(doc(guest, 'testReports', 'not-a-uuid'), rep('G1')));
await assertFails(setDoc(doc(guest, 'testReports', R), rep('G1', {extra: 1})));
await assertSucceeds(setDoc(doc(guest, 'testReports', R), rep('G1', {layout: '{"zones":[]}'})));         // D-110: the world's layout
await assertFails(setDoc(doc(guest, 'testReports', R), rep('G1', {layout: 'x'.repeat(60001)})));
await assertFails(setDoc(doc(guest, 'testReports', R), rep('G1', {layout: {zones: []}})));             // a text, not a map
await assertFails(setDoc(doc(guest, 'testReports', R), rep('G1', {md: 'x'.repeat(200001)})));
await assertFails(setDoc(doc(guest, 'testReports', R), rep('G1', {updatedAt: 5})));
await assertFails(deleteDoc(doc(guest, 'testReports', R)));
await assertSucceeds(getDoc(doc(organizer, 'testReports', R)));
await assertSucceeds(getDocs(query(collection(organizer, 'testReports'), limit(5))));

// Anything else is closed.
await assertFails(setDoc(doc(organizer, 'other', 'x'), {a: 1}));
await assertFails(getDoc(doc(organizer, 'other', 'x')));

await env.cleanup();
console.log('PASS firestore.rules');

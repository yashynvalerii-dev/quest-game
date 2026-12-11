// database.rules.json on the local Realtime Database emulator (CI job "firestore-rules", second step; free, no project
// access, no secrets). Pings (owner 2026-12-11): a member creates his ping, nobody rewrites it, only the author removes it.
// Run: npx firebase emulators:exec --only database --project demo-quest-game "node tests/rules/database-rules.emulator.mjs"
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {ref, set, remove} from 'firebase/database';

const env = await initializeTestEnvironment({
  projectId: 'demo-quest-game',
  database: {rules: readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000},
});
const T = Date.now();
await env.withSecurityRulesDisabled(async c => {
  const db = c.database();
  await set(ref(db, 'parties/ABCDEF/meta'), {owner: 'O1', questId: 'q', title: 't', created: T, open: true, teams: 1});
  await set(ref(db, 'parties/ABCDEF/mem/P1'), {name: 'Игрок 1', team: 'A', t: T});
  await set(ref(db, 'parties/ABCDEF/mem/P2'), {name: 'Игрок 2', team: 'A', t: T});
});
const as = uid => env.authenticatedContext(uid).database();
const ping = by => ({by, team: 'A', kind: 'here', lat: 50, lng: 10, t: T});
const p1 = as('P1'), p2 = as('P2'), outsider = as('X9');

await assertSucceeds(set(ref(p1, 'parties/ABCDEF/ping/k1'), ping('P1')));
await assertFails(set(ref(p1, 'parties/ABCDEF/ping/k1'), {...ping('P1'), kind: 'danger'})); // never rewritten
await assertFails(set(ref(p2, 'parties/ABCDEF/ping/k2'), ping('P1')));                     // not in another's name
await assertFails(remove(ref(p2, 'parties/ABCDEF/ping/k1')));                              // not another's ping
await assertFails(remove(ref(outsider, 'parties/ABCDEF/ping/k1')));                        // not a stranger
await assertSucceeds(remove(ref(p1, 'parties/ABCDEF/ping/k1')));                           // the author takes it back
await env.cleanup();
console.log('PASS database.rules.json');

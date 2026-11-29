// The debug tracker run (GitHub Actions, every 10 minutes; workflow debug-tracker on main). Reads the lab run
// documents over the Firestore REST API with the read-only token (Workload Identity, service account qg-reader —
// the same as the cloud reader on ops/cloud-reports) and opens GitHub Issues through the gh CLI. Writes nothing to
// Firestore and nothing to Git. Pure part: scripts/tracker-lib.mjs.
import {execFileSync} from 'node:child_process';
import {issuesFor, LABELS} from './tracker-lib.mjs';

const BASE = 'https://firestore.googleapis.com/v1/projects/quest-game-city/databases/(default)/documents';
const token = process.env.FIRESTORE_TOKEN;
if (!token) throw new Error('FIRESTORE_TOKEN missing');

function value(v) {
  if (v == null) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(value);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, value(x)]));
  return undefined;
}
const r = await fetch(`${BASE}/labRuns?pageSize=200`, {headers: {Authorization: `Bearer ${token}`}});
if (!r.ok) throw new Error(`Firestore ${r.status}: ${(await r.text()).slice(0, 300)}`);
const docs = ((await r.json()).documents || []).map(d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, value(x)])));
// the lab's own store wraps arrays inside arrays as {_: [...]} (public/quest/store.js): unwrap
const unwrap = v => (Array.isArray(v) ? v.map(x => (x && typeof x === 'object' && Array.isArray(x._) && Object.keys(x).length === 1 ? unwrap(x._) : unwrap(x)))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)])) : v);
const plain = docs.map(unwrap);

const gh = (...args) => execFileSync('gh', args, {encoding: 'utf8'});
for (const name of Object.values(LABELS)) { try { gh('label', 'create', name, '--force', '--color', name === LABELS.tracker ? '5319e7' : 'fbca04'); } catch {} }
const bodies = JSON.parse(gh('issue', 'list', '--label', LABELS.tracker, '--state', 'all', '--limit', '500', '--json', 'body'));
const seen = new Set(bodies.flatMap(i => [...String(i.body).matchAll(/<!-- qg-tracker:(.+?) -->/g)].map(m => m[1])));
const open = issuesFor(plain, seen);
for (const i of open.slice(0, 10)) { // at most 10 per run: a flood would bury the useful ones
  gh('issue', 'create', '--title', i.title, '--body', i.body, ...i.labels.flatMap(l => ['--label', l]));
  console.log(`opened: ${i.title}`);
}
console.log(`OK: ${plain.length} lab documents, ${open.length} new issue(s)`);

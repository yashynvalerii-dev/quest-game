// Quest Game cloud reader — runs ONLY in GitHub Actions (workflow cloud-reports on branch ops/cloud-reports).
// Reads the organizer's quests over the Firestore REST API with a short-lived, read-only token (Workload Identity,
// no key files; dev-hub guides/FIREBASE_CLOUD_DATA.md §6) and writes SUMMARIES to reports/cloud/.
// Never written to Git: coordinates, e-mail, uid. Point positions become distances between consecutive points.
// Owner 2026-11-19: quest texts are the owner's work — the developer reads them to advise; lab run reports
// (collection labRuns) are read too, so test runs can be debugged.
import {mkdirSync, writeFileSync} from 'node:fs';
import {validateQuest} from '../public/quest/format.js';

export const PROJECT = 'quest-game-city';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// Firestore REST value -> plain JS (all types the quests use).
export function value(v) {
  if (v == null) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(value);
  if ('mapValue' in v) return fields(v.mapValue.fields);
  return undefined;
}
export function fields(f = {}) {
  const out = {};
  for (const [k, v] of Object.entries(f)) out[k] = value(v);
  return out;
}

export async function listAll(fetchImpl, token, path, pageSize = 100) {
  const docs = [];
  let pageToken = '';
  do {
    const url = `${BASE}/${path}?pageSize=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const r = await fetchImpl(url, {headers: {Authorization: `Bearer ${token}`}});
    if (!r.ok) throw Error(`Firestore ${r.status} for ${path}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    for (const d of j.documents || []) docs.push({_id: d.name.split('/').pop(), _updated: d.updateTime, ...fields(d.fields)});
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return docs;
}

// Great-circle distance in metres (same formula the game uses for arrival).
export function metres(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const hasPoint = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);

// Free text may contain an address or coordinates typed by hand: keep the words, hide those.
export function scrub(text) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi, '[почта]')
    .replace(/\+?\d[\d\s()-]{7,}\d/g, '[телефон]')
    .replace(/-?\d{1,3}[.,]\d{4,}/g, '[координаты]');
}

// Everything of a node except where it is (format v1 and v2).
function nodeRow(n) {
  const p = n.place || {};
  const checks = n.checks?.list || (n.complete ? [{kind: n.complete.type, confirm: n.complete.button}] : []);
  return {
    id: n.id, type: n.type, title: scrub(n.title), text: scrub(n.text),
    place: n.place ? {kind: p.kind ?? null, radiusM: p.radiusM ?? null, playerRadiusM: p.playerRadiusM ?? null, object: p.osm ?? p.object ?? null} : null,
    show: n.show?.mode ?? null,
    checks: checks.map(c => ({kind: c.kind, confirm: c.confirm ? scrub(c.confirm) : undefined, value: c.value ? scrub(c.value) : undefined,
      values: c.values ? c.values.map(scrub) : undefined, attempts: c.attempts})),
    need: n.checks?.need, points: n.points, hints: (n.hints || []).map(h => ({text: scrub(h.text), cost: h.cost, when: h.when})),
    hidden: n.hidden || undefined, reserve: n.reserve || undefined, options: n.options, tasks: n.tasks, revision: n.revision ?? null,
  };
}

// What the developer needs to see a mistake — and nothing personal.
export function summarize(doc) {
  const {_id, _updated, ownerUid, updatedAt, ...quest} = doc;
  const v2 = quest.formatVersion === 2;
  const check = v2 ? {ok: null, issues: [], note: 'format v2: checked in the constructor/lab'} : validateQuest(quest);
  const tasks = (quest.nodes || []).filter(n => n?.type === 'task');
  let prev = null;
  const taskRows = tasks.map((t, i) => {
    const p = t.place || {};
    const row = {
      n: i + 1, id: t.id, title: scrub(t.title), text: scrub(t.text), textLength: (t.text || '').length, revision: t.revision ?? null,
      radiusM: p.radiusM ?? null, playerRadiusM: p.playerRadiusM ?? null, exitBufferPct: p.exitBufferPct ?? null,
      show: t.show?.mode ?? null, complete: t.complete?.type ?? null, button: t.complete?.button ?? null,
      point: hasPoint(p), fromPreviousM: null,
    };
    if (hasPoint(p)) {
      if (prev) row.fromPreviousM = Math.round(metres(prev, p));
      prev = p;
    }
    return row;
  });
  return {
    id: _id, title: quest.title || '', status: quest.status ?? null, formatVersion: quest.formatVersion ?? null,
    updated: (updatedAt || _updated || '').slice(0, 19),
    participants: Array.isArray(quest.participants) ? quest.participants.length : null,
    tasks: taskRows,
    routeM: taskRows.reduce((sum, r) => sum + (r.fromPreviousM || 0), 0),
    finishText: scrub((quest.nodes || []).find(n => n?.type === 'finish')?.text ?? ''),
    nodes: (quest.nodes || []).map(nodeRow),
    edges: (quest.edges || []).map(e => ({from: e.from, to: e.to, when: e.when, do: e.do})),
    settings: quest.settings ? {...quest.settings, contact: quest.settings.contact ? scrub(quest.settings.contact) : quest.settings.contact} : null,
    vars: quest.vars ?? null,
    // Participant codes are access keys: issues about them keep their kind, not the code itself.
    check: {ok: check.ok, note: check.note, issues: check.issues.map(({params, ...rest}) => (rest.code.startsWith('participants.') ? rest : {...rest, params}))},
  };
}

export function assertSafe(obj) {
  const text = JSON.stringify(obj);
  for (const re of [/"(lat|lon|latitude|longitude|ownerUid|uid|email)"\s*:/i, /[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i, /\b\d{1,3}\.\d{5,}\b/, /\+\d[\d\s()-]{7,}\d/]) {
    if (re.test(text)) throw Error(`privacy check failed: ${re}`);
  }
}

export async function run({fetchImpl = fetch, token = process.env.FIRESTORE_TOKEN, outDir = 'reports/cloud'} = {}) {
  if (!token) throw Error('FIRESTORE_TOKEN missing');
  mkdirSync(`${outDir}/quests`, {recursive: true});
  const quests = (await listAll(fetchImpl, token, 'quests')).map(summarize);
  for (const q of quests) {
    assertSafe(q);
    writeFileSync(`${outDir}/quests/${q.id}.json`, `${JSON.stringify(q, null, 2)}\n`);
  }
  // Lab run reports: summaries the lab wrote (no coordinates by design); journal texts are scrubbed again.
  mkdirSync(`${outDir}/lab`, {recursive: true});
  const runs = (await listAll(fetchImpl, token, 'labRuns')).map(({_id, _updated, ownerUid, updatedAt, report, title}) => {
    const r = report || {};
    return {questId: _id, title: scrub(title), updated: (updatedAt || _updated || '').slice(0, 19), ...r,
      journal: (r.journal || []).map(e => ({...e, text: scrub(e.text), who: scrub(e.who)})),
      players: (r.players || []).map(p => ({...p, name: scrub(p.name)}))};
  });
  for (const r of runs) {
    assertSafe(r);
    writeFileSync(`${outDir}/lab/${r.questId}.json`, `${JSON.stringify(r, null, 2)}\n`);
  }
  const index = quests
    .map(({id, title, status, updated, tasks, routeM, check}) => ({id, title, status, updated, tasks: tasks.length, routeM, ok: check.ok, errors: check.issues.filter(i => i.level === 'error').length}))
    .sort((a, b) => b.updated.localeCompare(a.updated));
  assertSafe(index);
  const labIndex = runs.map(r => ({questId: r.questId, title: r.title, updated: r.updated, players: (r.players || []).length,
    finished: (r.players || []).filter(p => p.finished).length})).sort((a, b) => b.updated.localeCompare(a.updated));
  assertSafe(labIndex);
  writeFileSync(`${outDir}/INDEX.json`, `${JSON.stringify({readAt: new Date().toISOString(), quests: index, labRuns: labIndex}, null, 2)}\n`);
  return index;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(i => console.log(`OK ${i.length} quest(s)`)).catch(e => { console.error(e.message); process.exit(1); });
}

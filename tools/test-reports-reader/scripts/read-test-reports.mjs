// Quest Game — tester field reports reader (D-089). Runs ONLY in GitHub Actions of this PRIVATE repository.
// Reads Firestore collection testReports (one document per playthrough, written by the players' phones) with a
// short-lived read-only token (Workload Identity, service account qg-reader, roles/datastore.viewer — no key files)
// and writes each report as Markdown + KML to reports/, plus reports/INDEX.md. The reports carry the testers' routes:
// they stay in this private repository and are never copied to the public quest-game repo, letters or news.
import {mkdirSync, writeFileSync, existsSync, readFileSync} from 'node:fs';
import {dirname} from 'node:path';

export const PROJECT = 'quest-game-city';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function value(v) {
  if (v == null) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  return undefined;
}
export async function listReports(fetchImpl, token, pageSize = 20) {
  const docs = [];
  let pageToken = '';
  do {
    const url = `${BASE}/testReports?pageSize=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const r = await fetchImpl(url, {headers: {Authorization: `Bearer ${token}`}});
    if (!r.ok) throw Error(`Firestore ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    for (const d of j.documents || []) {
      const f = {};
      for (const [k, v] of Object.entries(d.fields || {})) f[k] = value(v);
      docs.push({id: d.name.split('/').pop(), updateTime: d.updateTime, ...f});
    }
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return docs;
}

const slug = s => String(s || '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 30) || 'player';
/** reports/<day>/<HHMM>-<code>-<name>-<id8>: one stable path per playthrough. */
export function pathOf(r) {
  const t = new Date(Number(r.startedAt) || Date.parse(r.updateTime) || 0).toISOString();
  return `reports/${t.slice(0, 10)}/${t.slice(11, 16).replace(':', '')}-${slug(r.code)}-${slug(r.name)}-${r.id.slice(0, 8)}`;
}

export function indexMd(reports) {
  const rows = [...reports].sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0)).map(r => {
    const p = pathOf(r).replace(/^reports\//, '');
    const when = new Date(Number(r.startedAt) || 0).toISOString().slice(0, 16).replace('T', ' ');
    return `| ${when} | ${r.name || '—'} | ${r.code || '—'} | ${String(r.title || '—').replace(/\|/g, '/')} | ${r.version || '—'} | ${String(r.updateTime || '').slice(0, 16).replace('T', ' ')} | [md](${p}.md)${r.kml ? ` · [kml](${p}.kml)` : ''} |`;
  });
  return [`# Отчёты тестировщиков (${reports.length})`, '', 'Время — UTC. Новые сверху. Пишет читалка (workflow «Test reports»), руками не править.', '',
    '| Начало | Игрок | Игра | Квест | Версия | Обновлён | Файлы |', '|---|---|---|---|---|---|---|', ...rows, ''].join('\n');
}

/** Writes changed files only; returns {written, skipped, bad}. */
export function writeReports(reports, {write = writeFileSync, exists = existsSync, read = p => readFileSync(p, 'utf8'), mkdir = d => mkdirSync(d, {recursive: true})} = {}) {
  let written = 0, skipped = 0;
  const bad = [];
  const good = reports.filter(r => {
    if (!ID_RE.test(r.id) || typeof r.md !== 'string') { bad.push(r.id); return false; }
    return true;
  });
  const put = (path, text) => {
    if (exists(path) && read(path) === text) { skipped++; return; }
    mkdir(dirname(path));
    write(path, text); written++;
  };
  for (const r of good) {
    const base = pathOf(r);
    put(`${base}.md`, r.md);
    if (r.kml) put(`${base}.kml`, r.kml);
  }
  put('reports/INDEX.md', indexMd(good)); // no read time inside: an unchanged list is not a new commit
  return {written, skipped, bad, count: good.length};
}

if (process.argv[1]?.endsWith('read-test-reports.mjs')) {
  const token = process.env.FIRESTORE_TOKEN;
  if (!token) { console.error('FIRESTORE_TOKEN is not set'); process.exit(2); }
  const reports = await listReports(fetch, token);
  const r = writeReports(reports);
  if (r.bad.length) console.log(`skipped malformed: ${r.bad.length}`);
  console.log(`reports ${r.count}, files written ${r.written}, unchanged ${r.skipped}`);
}

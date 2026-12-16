// Self-test of the reader on a fake Firestore (runs before every real read).
import assert from 'node:assert/strict';
import {listReports, writeReports, pathOf} from './read-test-reports.mjs';

const doc = (id, f) => ({name: `projects/p/databases/(default)/documents/testReports/${id}`, updateTime: '2026-12-15T15:09:00Z',
  fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'number' ? {integerValue: String(v)} : {stringValue: v}]))});
const A = '0b6f7c1e-4a2d-4c3b-9e8f-1a2b3c4d5e6f', B = '1b6f7c1e-4a2d-4c3b-9e8f-1a2b3c4d5e6f';
const pages = [
  {documents: [doc(A, {uid: 'x', code: 'VYW49A', name: 'Serega', title: 'Эхо', version: 'v0.99.9', startedAt: Date.UTC(2026, 11, 15, 14, 42), md: '# A', kml: '<kml/>'})], nextPageToken: 't2'},
  {documents: [doc(B, {uid: 'y', code: 'FNSZTY', name: '', title: 'Чужой | сигнал', startedAt: Date.UTC(2026, 11, 15, 9, 17), md: '# B'}), doc('bad', {md: 'x'})]},
];
let call = 0;
const fake = async url => { assert.ok(url.includes('/testReports?pageSize=')); return {ok: true, json: async () => pages[call++]}; };
const reports = await listReports(fake, 't');
assert.equal(reports.length, 3);
assert.equal(pathOf(reports[0]), 'reports/2026-12-15/1442-VYW49A-Serega-0b6f7c1e');
const files = new Map();
const io = {write: (p, t) => files.set(p, t), exists: p => files.has(p), read: p => files.get(p), mkdir: () => {}};
let r = writeReports(reports, io);
assert.deepEqual([r.count, r.written, r.bad], [2, 4, ['bad']]);
assert.match(files.get('reports/INDEX.md'), /\| 2026-12-15 14:42 \| Serega \| VYW49A \| Эхо \| v0\.99\.9 \|/);
assert.ok(files.get('reports/INDEX.md').indexOf('Serega') < files.get('reports/INDEX.md').indexOf('FNSZTY'), 'newest first');
assert.match(files.get('reports/INDEX.md'), /Чужой \/ сигнал/);
r = writeReports(reports, io);
assert.equal(r.written, 0, 'unchanged files are not rewritten');
console.log('PASS reader self-test');

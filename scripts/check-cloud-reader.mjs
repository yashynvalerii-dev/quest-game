// Self-test of scripts/cloud-reader.mjs against a fake Firestore REST answer (runs before every real read).
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run, value, assertSafe} from './cloud-reader.mjs';

const s = v => ({stringValue: v}), i = v => ({integerValue: String(v)}), d = v => ({doubleValue: v});
const map = f => ({mapValue: {fields: f}}), arr = a => ({arrayValue: {values: a}});
const task = (id, title, lat, lon) => map({
  id: s(id), type: s('task'), title: s(title), text: s('Идите сюда.'), who: s('each'), revision: i(1),
  place: map({kind: s('circle'), lat: d(lat), lon: d(lon), radiusM: i(30), playerRadiusM: i(30), exitBufferPct: i(15)}),
  show: map({mode: s('map-point')}), complete: map({type: s('arrive-confirm'), button: s('Отметиться')}),
});
const doc = {
  name: 'projects/quest-game-city/databases/(default)/documents/quests/q-test',
  updateTime: '2026-11-18T18:00:00.000Z',
  fields: {
    format: s('quest-game/scenario'), formatVersion: i(1), id: s('q-test'), title: s('Тест'), status: s('draft'),
    participants: arr([map({code: s('K7M3QX')}), map({code: s('K7M3QX')})]), start: s('t1'), ownerUid: s('SECRET-UID'),
    nodes: arr([task('t1', 'A', 50.1, 11.0), task('t2', 'B', 50.101, 11.0), map({id: s('end'), type: s('finish'), text: s('Готово')})]),
    edges: arr([map({from: s('t1'), to: s('t2')}), map({from: s('t2'), to: s('end')})]),
  },
};

assert.deepEqual(value(arr([i(1), map({a: s('x')})])), [1, {a: 'x'}]);

const out = mkdtempSync(join(tmpdir(), 'qg-reader-'));
const labDoc = {
  name: 'projects/quest-game-city/databases/(default)/documents/labRuns/q-test', updateTime: '2026-11-19T10:00:00.000Z',
  fields: {questId: s('q-test'), title: s('Тест'), ownerUid: s('SECRET-UID'), report: map({
    players: arr([map({name: s('Игрок 1'), points: i(10)})]),
    journal: arr([map({t: s('10:00:00'), who: s('Игрок 1'), kind: s('opened'), text: s('открыто: 50.123456, 11.123456')})])})},
};
const fetchImpl = async url => {
  assert.match(url, /\/documents\/(quests|labRuns)\?pageSize=100$/);
  return {ok: true, json: async () => ({documents: [url.includes('labRuns') ? labDoc : doc]})};
};
const index = await run({fetchImpl, token: 'test', outDir: out});
assert.equal(index.length, 1);
assert.equal(index[0].ok, false); // duplicate code -> an issue without the code itself
const q = JSON.parse(readFileSync(join(out, 'quests', 'q-test.json'), 'utf8'));
assert.equal(q.tasks.length, 2);
assert.equal(q.tasks[1].fromPreviousM, 111); // 0.001° of latitude ≈ 111 m
assert.equal(q.participants, 2);
assert.deepEqual(q.check.issues, [{level: 'error', code: 'participants.duplicate'}]);
const text = readFileSync(join(out, 'quests', 'q-test.json'), 'utf8') + readFileSync(join(out, 'INDEX.json'), 'utf8');
assert.doesNotMatch(text, /SECRET-UID|K7M3QX|50\.1|"lat"|"lon"/);

const lab = JSON.parse(readFileSync(join(out, 'lab', 'q-test.json'), 'utf8'));
assert.equal(lab.players[0].points, 10);
assert.equal(lab.journal[0].text, 'открыто: [координаты], [координаты]');
assert.equal(q.tasks[0].text, 'Идите сюда.');
assert.doesNotMatch(readFileSync(join(out, 'lab', 'q-test.json'), 'utf8'), /SECRET-UID/);

assert.throws(() => assertSafe({lat: 50.1}));
assert.throws(() => assertSafe({note: 'mail me at someone@example.test'}));
assert.throws(() => assertSafe({x: 50.123456}));
console.log('PASS cloud reader self-test');

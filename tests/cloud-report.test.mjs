// D-089: the field report's cloud copy — the document shape and the upload schedule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CLOUD_REPORT, reportDoc, createUploader, newReportId, REPORT_ID_RE} from '../public/player/cloudreport.js';

const field = {code: 'VYW49A', questId: 'q-1', title: 'Эхо', version: 'v1', startedAt: 123};

test('a report id is a UUID; the document keeps only known fields and cuts what is too long', () => {
  assert.match(newReportId(), REPORT_ID_RE);
  const d = reportDoc(field, {md: 'отчёт', kml: '<kml/>', name: 'Serega', version: 'v0.99.9'});
  assert.deepEqual(Object.keys(d).sort(), ['code', 'kml', 'md', 'name', 'questId', 'startedAt', 'title', 'version']);
  const long = reportDoc(field, {md: 'я'.repeat(CLOUD_REPORT.md + 10), kml: 'x'.repeat(CLOUD_REPORT.kml + 1)});
  assert.ok(long.md.length <= CLOUD_REPORT.md && long.md.includes('обрезан'));
  assert.equal(long.kml, undefined, 'a too long track is left out, the text report still goes');
});

test('the uploader sends at once, then every 2 minutes; forced sends go now; nothing without consent or network', async () => {
  let t = 1000, sent = [], ok = true, agreed = true, net = true;
  const up = createUploader({put: async (id, d) => { if (!ok) throw Object.assign(Error('x'), {code: 'unavailable'}); sent.push([id, d.md, t]); },
    build: () => ({id: 'r1', data: {md: `at ${t}`}}), allowed: () => agreed, online: () => net, now: () => t});
  assert.equal(await up.flush(), true);
  t += 1000; assert.equal(await up.flush(), false, 'not due yet');
  assert.equal(await up.flush(true), true, 'forced (background, back online)');
  t += CLOUD_REPORT.everyMs; assert.equal(await up.flush(), true);
  assert.equal(sent.length, 3);
  assert.deepEqual(up.status(), {sentAt: t, error: null});
  agreed = false; t += CLOUD_REPORT.everyMs; assert.equal(await up.flush(true), false);
  agreed = true; net = false; assert.equal(await up.flush(true), false);
  net = true; ok = false; assert.equal(await up.flush(true), false);
  assert.equal(up.status().error, 'unavailable');
  ok = true; t += CLOUD_REPORT.retryMs - 1; assert.equal(await up.flush(), false, 'retry waits retryMs');
  t += 1; assert.equal(await up.flush(), true);
  assert.equal(up.status().error, null);
});

test('one upload at a time; a build that throws does not lock the uploader; the error goes to diagnostics once', async () => {
  let release, calls = 0, errors = [], fail = false;
  const up = createUploader({put: () => { calls++; return new Promise(r => { release = r; }); },
    build: () => { if (fail) throw Error('boom'); return {id: 'r', data: {}}; }, allowed: () => true, onError: e => errors.push(e)});
  const a = up.flush(true), b = up.flush(true);
  release(); await a; await b;
  assert.equal(calls, 1);
  fail = true;
  assert.equal(await up.flush(true), false);
  assert.equal(await up.flush(true), false);
  assert.deepEqual(errors, ['boom']);
  fail = false;
  const c = up.flush(true); release(); assert.equal(await c, true);
});

// The debug tracker (owner «да» 2026-11-29): lab run documents → GitHub Issues (scripts/tracker-lib.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {issuesFor, scrub, markerOf, LABELS} = await import('../scripts/tracker-lib.mjs');

const doc = (extra = {}) => ({questId: 'q1', title: 'Пиратский клад', report: {
  build: {at: '2026-11-29T19:00:00Z', version: 'v0.19.0', findings: [
    {level: 'error', kind: 'build', text: 'Пустой шаг'}, {level: 'warning', kind: 'logic', text: 'Переменная gold не читается'}],
  markdown: '## Отчёт сборки\n- ❌ Пустой шаг (50.97861, 11.03012) пишите на a@b.de'},
  journal: [{t: '20:01', who: 'Игрок 1', kind: 'script-error', text: 'Ошибка сценария: no step x (script/error)'}, {t: '20:02', kind: 'info', text: 'ок'}],
  ...extra}});

test('a play report with findings → one issue; a script error in the lab → one issue; nothing twice', () => {
  const list = issuesFor([doc()], new Set());
  assert.equal(list.length, 2);
  const [build, run] = list;
  assert.match(build.title, /Играть «Пиратский клад» \(q1\): ошибок 1, предупреждений 1/);
  assert.deepEqual(build.labels, [LABELS.tracker, 'сборка', 'логика']);
  assert.ok(build.body.includes(markerOf(build.key)));
  assert.doesNotMatch(build.body, /50\.97861|a@b\.de/); // coordinates and addresses never reach the issue
  assert.deepEqual(run.labels, [LABELS.tracker, 'выполнение']);
  assert.match(run.title, /Лаборатория .*no step x/);
  assert.deepEqual(issuesFor([doc()], new Set([build.key, run.key])), []);
  assert.equal(issuesFor([doc(), doc()], new Set()).length, 2); // the same report twice — once
});

test('a clean play and a report without build make no issue', () => {
  assert.deepEqual(issuesFor([{questId: 'q2', report: {build: {at: 'x', findings: []}, journal: []}}, {questId: 'q3', report: {}}], new Set()), []);
  assert.equal(scrub('звоните +49 361 1234567'), 'звоните [телефон]');
});

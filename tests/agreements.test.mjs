// D-083: the test stage's formal agreement — kept per version on this phone, named in the field report.
import test from 'node:test';
import assert from 'node:assert/strict';
import ru from '../public/locales/ru.js';
import {accepted, accept, AGREEMENT_BOXES, AGREEMENT_VERSION} from '../public/agreements.js';
import {newFieldLog, fieldMarkdown} from '../public/player/fieldlog.js';

const mem = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v)}; };

test('accepted once per version; every box has its text', () => {
  const st = mem();
  assert.equal(accepted('player', st), null);
  accept('player', st, 1000);
  assert.deepEqual(accepted('player', st), {v: AGREEMENT_VERSION, at: 1000});
  st.setItem('qg.agreement.player', JSON.stringify({v: 'old', at: 1}));
  assert.equal(accepted('player', st), null, 'a new version asks again');
  for (const [kind, boxes] of Object.entries(AGREEMENT_BOXES)) for (const b of boxes) assert.ok(ru[`agree.${kind}.${b}`], `${kind}.${b}`);
});

test('the field report names the agreement', () => {
  const log = newFieldLog({questId: 'q', title: 'q', at: 0});
  log.agreement = {v: AGREEMENT_VERSION, at: 0};
  assert.match(fieldMarkdown(log, {quest: {zones: [], script: {code: ''}}, st: null, now: 1000}), /Соглашение игрока: test-1, принято 1970/);
});

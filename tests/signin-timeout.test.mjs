import test from 'node:test';
import assert from 'node:assert/strict';

function fakeRoot() {
  const els = {};
  const el = () => ({textContent: '', dataset: {}, hidden: false, disabled: false, listeners: {}, addEventListener(k, f) { this.listeners[k] = f; }});
  for (const k of ['status', 'signin', 'signout', 'quests', 'list']) els[k] = el();
  return {els, dataset: {}, querySelector: sel => { const m = /data-org="(\w+)"/.exec(sel); return m ? els[m[1]] || null : null; }};
}

test('«Подключение…» never hangs: after the wait — a plain message and «Повторить» that tries again', async () => {
  const {organizerView} = await import('../public/organizer.js');
  const root = fakeRoot();
  let calls = 0;
  const view = organizerView(root, {createCloudImpl: () => { calls++; return new Promise(() => {}); }, online: () => true, waitMs: 20});
  await (view?.open?.() ?? new Promise(r => setTimeout(r, 60)));
  await new Promise(r => setTimeout(r, 40));
  assert.equal(root.dataset.state, 'error');
  assert.match(root.els.status.textContent, /20 секунд/);
  assert.equal(root.els.signin.hidden, false);
  assert.match(root.els.signin.textContent, /Повторить/);
  root.els.signin.listeners.click();
  await new Promise(r => setTimeout(r, 60));
  assert.ok(calls >= 2);
});

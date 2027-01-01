// Self-update (owner 2026-12-14; Radar Fox b0038): look for a new version on resume and hourly; outside a game reload,
// in a game a bar and a safe point; the waiting worker is switched on before the reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function fakes({waiting = null, controller = {}} = {}) {
  const listeners = {}, docListeners = {};
  const reg = {waiting, updated: 0, update() { this.updated++; return Promise.resolve(); }};
  const sw = {controller, addEventListener: (k, fn) => { (listeners[k] ??= []).push(fn); }, getRegistration: async () => reg,
    fire: k => (listeners[k] || []).forEach(fn => fn())};
  const doc = {hidden: false, addEventListener: (k, fn) => { (docListeners[k] ??= []).push(fn); }, fire: k => (docListeners[k] || []).forEach(fn => fn())};
  return {sw, doc, reg};
}

test('a switched-on new version (controllerchange) calls onReady once; the first install does not', async () => {
  const mod = await import(`../public/offline/update.js?a=${Math.random()}`);
  const {sw, doc} = fakes({controller: null});
  let ready = 0, tick = null;
  mod.watchForUpdates({sw, doc, onReady: () => ready++, every: fn => { tick = fn; }});
  sw.fire('controllerchange'); // the first worker taking the page: not an update
  assert.equal(ready, 0);
  sw.fire('controllerchange');
  sw.fire('controllerchange');
  assert.equal(ready, 1);
  assert.equal(mod.updatePending(), true);
  assert.equal(typeof tick, 'function');
});

test('it looks on resume after the gap and hourly; a waiting worker (behind a game) is «ready»', async () => {
  const mod = await import(`../public/offline/update.js?b=${Math.random()}`);
  const {sw, doc, reg} = fakes();
  let t = 0, ready = 0, tick = null;
  mod.watchForUpdates({sw, doc, onReady: () => ready++, now: () => t, every: fn => { tick = fn; }});
  await new Promise(r => setTimeout(r, 0));
  doc.fire('visibilitychange'); // too soon
  await new Promise(r => setTimeout(r, 0));
  assert.equal(reg.updated, 0);
  t = mod.UPDATE_CHECK.resumeGapMs;
  doc.fire('visibilitychange');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(reg.updated, 1);
  reg.waiting = {postMessage() {}};
  tick();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(reg.updated, 2);
  assert.equal(ready, 1);
});

test('applyUpdate switches the waiting worker on, then reloads; without one — a plain reload', async () => {
  const mod = await import(`../public/offline/update.js?c=${Math.random()}`);
  const posted = [];
  const {sw, reg} = fakes({waiting: {postMessage: m => posted.push(m)}});
  let reloads = 0;
  await mod.applyUpdate({sw, reload: () => reloads++});
  assert.deepEqual(posted, [{type: 'qg-skip-waiting'}]);
  assert.equal(reloads, 0);
  sw.fire('controllerchange');
  assert.equal(reloads, 1);
  const again = await import(`../public/offline/update.js?d=${Math.random()}`);
  const plain = fakes();
  await again.applyUpdate({sw: plain.sw, reload: () => reloads++});
  assert.equal(reloads, 2);
});

test('the app: reload outside a game, a bar in a game or the lab; «Начать заново» is a safe point', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(\(name === 'play' && play\?\.inGame\) \|\| name === 'lab'\) \{ showUpdateBar\(\); return; \}/);
  assert.match(app, /editor\?\.flush/);
  const play = readFileSync(new URL('../public/play.js', import.meta.url), 'utf8');
  assert.match(play, /if \(updatePending\(\)\) applyUpdate\(\);/);
});

test('outside a game the reload is quiet only before the first touch and with no dialog open (owner 2027-01-01)', async () => {
  const {quietReload, QUIET_RELOAD_MS} = await import(`../public/offline/update.js?q=${Math.random()}`);
  assert.equal(quietReload({loadedAt: 0, now: 3000, touched: false, dialogOpen: false}), true);
  assert.equal(quietReload({loadedAt: 0, now: 3000, touched: true, dialogOpen: false}), false);
  assert.equal(quietReload({loadedAt: 0, now: 3000, touched: false, dialogOpen: true}), false);
  assert.equal(quietReload({loadedAt: 0, now: QUIET_RELOAD_MS + 1, touched: false, dialogOpen: false}), false);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /showUpdateBar\('update.ready.page'\)/);
});

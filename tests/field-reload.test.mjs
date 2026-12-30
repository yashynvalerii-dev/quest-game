// Field test 2026-12-30: pull-to-refresh reloaded the page in the forest; the reload waited for the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const part = (from, to) => sw.slice(sw.indexOf(from), sw.indexOf(to, sw.indexOf(from)) + to.length);
const isLib = new Function(`${part('const LIB_PREFIXES', ';\n')}${part('const isLib', ';\n')}return isLib;`)();

test('the page does not reload on a pull down', () => {
  assert.match(css, /html, body \{ overscroll-behavior-y: contain; \}/);
});

test('versioned CDN libraries are kept on the phone', () => {
  assert.ok(isLib('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'));
  assert.ok(isLib('https://unpkg.com/@geoman-io/leaflet-geoman-free@2.17.0/dist/leaflet-geoman.css'));
  assert.ok(isLib('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'));
  assert.ok(isLib('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'));
  assert.ok(!isLib('https://firestore.googleapis.com/v1/projects/x'), 'data is never cached here');
  assert.ok(!isLib('https://tile.openstreetmap.org/15/1/2.png'));
  assert.ok(!isLib('https://unpkg.com/leaflet/dist/leaflet.js'), 'unversioned URLs change their content');
});

test('the app waits for the network a few seconds, then opens from the cache', () => {
  assert.match(sw, /const NETWORK_WAIT_MS = 3000;/);
  assert.match(sw, /Promise\.race\(\[network, late\]\)/);
  assert.match(sw, /name !== CACHE_NAME\) await caches\.delete/, 'old builds go, libraries stay');
});

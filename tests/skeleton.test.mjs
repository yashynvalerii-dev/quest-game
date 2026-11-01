// G1 step 1: structural checks of the static site. Run: npm test (Node >= 22).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const PUBLIC = join(ROOT, 'public');
const read = path => readFileSync(join(ROOT, path), 'utf8');

const {APP, displayVersion} = await import('../public/version.js');
const {t, hasKey, setLocale} = await import('../public/i18n.js');
const ru = (await import('../public/locales/ru.js')).default;

test('version is semantic and build is bNNNN', () => {
  assert.match(APP.version, /^\d+\.\d+\.\d+$/);
  assert.match(APP.build, /^b\d{4}$/);
  assert.equal(displayVersion, `v${APP.version} ${APP.build}`);
});

test('service worker cache name follows the build number', () => {
  const sw = read('public/service-worker.js');
  assert.ok(sw.includes(`'quest-game-${APP.build}'`), 'bump CACHE_NAME together with version.js');
});

test('every file of the service worker app shell exists', () => {
  const sw = read('public/service-worker.js');
  const list = sw.match(/APP_SHELL = \[([\s\S]*?)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const path of list) {
    if (path === '/') continue;
    assert.ok(existsSync(join(PUBLIC, path)), `missing ${path}`);
  }
  for (const module of ['app.js', 'version.js', 'i18n.js', 'locales/ru.js']) {
    assert.ok(list.includes(`/${module}`), `${module} must be in the app shell`);
  }
});

test('all data-i18n keys in index.html exist in the Russian locale', () => {
  const html = read('public/index.html');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]);
  assert.ok(keys.length > 0);
  for (const key of keys) assert.ok(hasKey(key, 'ru'), `missing locale key ${key}`);
});

test('all t() keys used in app.js exist in the Russian locale', () => {
  const app = read('public/app.js');
  for (const [, key] of app.matchAll(/\bt\('([^']+)'/g)) assert.ok(hasKey(key, 'ru'), `missing locale key ${key}`);
});

test('t() substitutes placeholders and falls back to the key', () => {
  setLocale('ru');
  assert.equal(t('footer.version', 'v1 b0002'), 'Версия v1 b0002');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.throws(() => setLocale('xx'));
});

test('locale texts are non-empty strings', () => {
  for (const [key, value] of Object.entries(ru)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim().length > 0, key);
  }
});

test('manifest is valid and points to existing icons', () => {
  const manifest = JSON.parse(read('public/manifest.json'));
  assert.equal(manifest.name, 'Quest Game');
  assert.equal(manifest.start_url, '/');
  for (const icon of manifest.icons) assert.ok(existsSync(join(PUBLIC, icon.src)), icon.src);
});

test('Firebase config targets quest-game-city and serves public/', () => {
  assert.equal(JSON.parse(read('.firebaserc')).projects.default, 'quest-game-city');
  const config = JSON.parse(read('firebase.json'));
  assert.equal(config.hosting.public, 'public');
  assert.equal(config.firestore.rules, 'firestore.rules');
});

test('Firestore rules stay closed in step 1', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /allow read, write: if false;/);
  assert.doesNotMatch(rules, /if true/);
});

test('no secrets or e-mail addresses in the published site', () => {
  for (const file of ['index.html', 'app.js', 'version.js', 'i18n.js', 'locales/ru.js', 'service-worker.js']) {
    const text = readFileSync(join(PUBLIC, file), 'utf8');
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[\w.]+/, `${file} contains an e-mail address`);
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20,}|-----BEGIN|private_key/, `${file} contains a secret`);
  }
});

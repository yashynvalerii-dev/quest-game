// The service worker's navigation fallback (2026-12-11): app routes get /index.html, the mini-game page in its frame
// gets itself — never the app (the lab showed the app inside the mini-game frame during a game).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
const shell = sw.slice(sw.indexOf('const APP_SHELL'), sw.indexOf('];', sw.indexOf('const APP_SHELL')) + 2);
const fn = sw.slice(sw.indexOf('function cacheKey'), sw.indexOf('\n}\n', sw.indexOf('function cacheKey')) + 2);
const cacheKey = new Function(`${shell}\n${fn}\nreturn cacheKey;`)();
const nav = path => cacheKey({mode: 'navigate'}, new URL(path, 'https://quest-game-city.web.app'));

test('navigations: the app for its routes, the mini-game page for its frame', () => {
  assert.equal(nav('/'), '/index.html');
  assert.equal(nav('/index.html'), '/index.html');
  assert.equal(nav('/#lab'), '/index.html');
  assert.equal(nav('/some/route'), '/index.html');
  assert.equal(nav('/minigame/tatham.html?puzzle=net&col=0:203040#5x5%231'), '/minigame/tatham.html');
  const req = {mode: 'cors'};
  assert.equal(cacheKey(req, new URL('https://x/app.js')), req, 'other requests keep their own key');
});

// The start page's «Продолжить игру» (owner 2026-12-22): the last game of this phone is remembered.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ru from '../public/locales/ru.js';
import {rememberGame, lastGame, LAST_GAME_KEY} from '../public/player/last-game.js';

const store = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v))}; };

test('the last game is remembered by code and title, and a broken record means none', () => {
  const s = store();
  assert.equal(lastGame(s), null);
  rememberGame(s, {code: '5KTD62', title: 'Эхо периметра'}, 1000);
  assert.deepEqual(lastGame(s), {code: '5KTD62', title: 'Эхо периметра', at: 1000});
  rememberGame(s, {code: 'bad code!'});
  assert.equal(lastGame(s).code, '5KTD62', 'a bad code is not written');
  s.setItem(LAST_GAME_KEY, '{"code":"<x>"}'); assert.equal(lastGame(s), null);
  s.setItem(LAST_GAME_KEY, 'nope'); assert.equal(lastGame(s), null);
  assert.equal(lastGame(null), null);
});

test('the start page has the «Продолжить» card and an open way to enter a code', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /data-home="continue"/);
  assert.match(html, /href="#play" data-home="player"/);
  for (const k of ['home.continue.title', 'home.continue.text', 'home.continue.open', 'home.player.open']) assert.ok(ru[k], k);
  assert.ok(readFileSync(new URL('../public/play.js', import.meta.url), 'utf8').includes('rememberGame('));
});

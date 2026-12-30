// D-107: the player's own notification sounds — choice cleaning, file checks, the store.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPrefs, loadPrefs, savePrefs, modeOf, checkFile, checkLength, maxSeconds, MY_SOUND_EVENTS, MY_SOUND_DEFAULT, VIBRATE_EVENTS} from '../public/player/my-sounds.js';
import {SOUNDS} from '../public/engine/sounds.js';
import {openStore} from '../public/offline/db.js';

test('every event has a standard sound from the library', () => {
  for (const e of MY_SOUND_EVENTS) assert.ok(SOUNDS.includes(MY_SOUND_DEFAULT[e]), e);
  for (const e of VIBRATE_EVENTS) assert.ok(MY_SOUND_EVENTS.includes(e));
});

test('stored choice is cleaned', () => {
  assert.deepEqual(cleanPrefs(null), {vibrate: true, events: {}});
  const p = cleanPrefs({vibrate: false, events: {popup: {mode: 'file', name: 'pda.mp3'}, ask: {mode: 'off'}, got: {mode: 'file'}, nope: {mode: 'off'}, lost: {mode: 'weird'}, press: {mode: 'default'}}});
  assert.deepEqual(p, {vibrate: false, events: {popup: {mode: 'file', name: 'pda.mp3'}, ask: {mode: 'off'}}});
  assert.equal(modeOf(p, 'popup'), 'file');
  assert.equal(modeOf(p, 'got'), 'default');
});

test('choice saved and loaded on the phone', () => {
  const m = new Map(); const st = {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v)};
  savePrefs({vibrate: true, events: {ping: {mode: 'off'}}}, st);
  assert.deepEqual(loadPrefs(st), {vibrate: true, events: {ping: {mode: 'off'}}});
  assert.deepEqual(loadPrefs({getItem: () => '{broken'}), {vibrate: true, events: {}});
});

test('file checks: audio, size, length by event', () => {
  assert.equal(checkFile(null), 'mysnd.err.none');
  assert.equal(checkFile({type: 'image/png', size: 10}), 'mysnd.err.type');
  assert.equal(checkFile({type: 'audio/mpeg', size: 600 * 1024}), 'mysnd.err.size');
  assert.equal(checkFile({type: 'audio/mpeg', size: 40 * 1024}), null);
  assert.equal(checkFile({type: '', size: 40 * 1024}), null); // some phones give no type
  assert.equal(maxSeconds('press'), 1);
  assert.equal(maxSeconds('popup'), 5);
  assert.equal(checkLength('popup', 4.2), null);
  assert.equal(checkLength('popup', 7), 'mysnd.err.long');
  assert.equal(checkLength('detector', 1.5), 'mysnd.err.long');
});

test('the sounds store exists (memory without IndexedDB)', async () => {
  const s = openStore('sounds', {idb: null});
  await s.set('popup', {name: 'a.mp3', bytes: new ArrayBuffer(4)});
  assert.equal((await s.get('popup')).name, 'a.mp3');
});

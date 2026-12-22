// Night mode (owner 2026-12-22): the gear's theme choice, «Авто» by the sun where the player stands.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {THEMES, themeNow, isNight} from '../public/player/theme.js';
import {cleanMapSettings, MAP_DEFAULTS} from '../public/player/mapdata.js';

const BERLIN = {lat: 52.52, lon: 13.40};

test('«Авто» follows the sun at the player\'s place', () => {
  assert.equal(themeNow('auto', {at: Date.UTC(2026, 11, 22, 11), ...BERLIN}), 'day'); // noon
  assert.equal(themeNow('auto', {at: Date.UTC(2026, 11, 22, 23), ...BERLIN}), 'grey'); // midnight
  assert.equal(themeNow('auto', {at: Date.UTC(2026, 5, 21, 19), ...BERLIN}), 'day'); // 21:00 in June: still light
  assert.equal(isNight(Date.UTC(2026, 11, 22, 16, 30), BERLIN.lat, BERLIN.lon), true); // after the December sunset
});

test('without a position «Авто» takes the phone\'s dark mode; a manual choice always wins', () => {
  assert.equal(isNight(Date.now()), null);
  assert.equal(themeNow('auto', {prefersDark: true}), 'grey');
  assert.equal(themeNow('auto', {prefersDark: false}), 'day');
  for (const k of ['day', 'grey', 'black']) assert.equal(themeNow(k, {at: Date.UTC(2026, 11, 22, 23), ...BERLIN, prefersDark: true}), k);
});

test('the setting is kept, a strange value falls back to «Авто»', () => {
  assert.deepEqual(THEMES, ['auto', 'day', 'grey', 'black']);
  assert.equal(MAP_DEFAULTS.theme, 'auto');
  assert.equal(cleanMapSettings({theme: 'black'}).theme, 'black');
  assert.equal(cleanMapSettings({theme: 'neon'}).theme, 'auto');
});

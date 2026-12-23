// D-103: the player's device named by the quest — the diegetic status line and the start screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import ru from '../public/locales/ru.js';
import {deviceOf, DEVICE_MAX} from '../public/player/skin.js';
import {bootLines} from '../public/player/boot.js';

test('a quest names its device, tidy and short; no name means a neutral screen', () => {
  assert.equal(deviceOf(null), '');
  assert.equal(deviceOf({settings: {}}), '');
  assert.equal(deviceOf({settings: {device: 42}}), '');
  assert.equal(deviceOf({settings: {device: '  ПДА   ·  Сеть Зоны '}}), 'ПДА · Сеть Зоны');
  assert.equal(deviceOf({settings: {device: 'x'.repeat(99)}}).length, DEVICE_MAX);
});

test('the start screen names the device and tells the link', () => {
  const on = bootLines('ПДА · Сеть Зоны', {online: true});
  assert.equal(on[0], '📟 ПДА · Сеть Зоны');
  assert.equal(on.at(-1), ru['play.boot.ok']);
  assert.equal(bootLines('ПДА', {online: false}).at(-1), ru['play.boot.offline']);
  for (const k of ['play.signal', 'play.nosignal', 'play.build', 'ed.device', 'ed.device.hint', 'ed.device.placeholder']) assert.ok(ru[k], k);
});

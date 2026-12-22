// D-101: skins of the player's screen — the scenarist's choice, «Базовое» by default; only CSS, never the game.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ru from '../public/locales/ru.js';
import {SKINS, skinOf} from '../public/player/skin.js';

test('a quest without a skin, or with an unknown one, looks «Базовое»', () => {
  assert.equal(skinOf(null), 'base');
  assert.equal(skinOf({settings: {}}), 'base');
  assert.equal(skinOf({settings: {skin: 'neon'}}), 'base');
  assert.equal(skinOf({settings: {skin: 'wasteland'}}), 'wasteland');
});

test('every skin has its name in the editor and its colours for day, grey and black night', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const k of SKINS) assert.ok(ru[`ed.skin.${k}`], k);
  const vars = ['--ph-bg', '--ph-surface', '--ph-text', '--ph-muted', '--ph-line', '--ph-ok', '--ph-bad', '--ph-accent'];
  for (const k of SKINS.filter(x => x !== 'base')) {
    for (const block of [`[data-skin=${k}] {`, `[data-skin=${k}][data-theme=grey] {`, `[data-skin=${k}][data-theme=black] {`]) {
      const i = css.indexOf(block); assert.ok(i > 0, block);
      const body = css.slice(i, css.indexOf('}', i));
      for (const v of vars) assert.ok(body.includes(`${v}:`), `${block} ${v}`);
    }
  }
});

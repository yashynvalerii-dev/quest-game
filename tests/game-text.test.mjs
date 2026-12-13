// D-068 step 1: every scenario text the player reads keeps its line breaks (one text component for the game).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const screen = readFileSync(new URL('../public/player/screen.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

test('the game text keeps line breaks and wraps long words', () => {
  const rule = css.match(/\.ph-text \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /white-space: pre-wrap/);
  assert.match(rule, /overflow-wrap: anywhere/);
});

test('scenario texts go through gameText, not a bare <p>', () => {
  // a scenario text (x.text, recap, lines) put straight into an element would lose its paragraphs
  const bare = screen.match(/h\('(p|span|small)', \{[^}]*\}, (\w+\.text|recap|l)\)/g) || [];
  assert.deepEqual(bare, []);
  assert.match(screen, /gameText\(recap, 'p', 'ph-recap-text'\)/, '«Последнее» (the scenarist’s report)');
});

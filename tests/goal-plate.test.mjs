// owner 2027-01-02: the goal of the step on a plate (🎯 pulses 3 times when it changes), the past calm, ▶ at the current step
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const screen = readFileSync(new URL('../public/player/screen.js', import.meta.url), 'utf8');

test('the goal plate: an accent tint and stripe, one flash; the mark pulses three times and rests; none with reduced motion', () => {
  assert.match(css, /\.ph-goal-text \{[^}]*border-left: 5px solid var\(--ph-accent/);
  assert.match(css, /\.ph-goal-mark \{[^}]*ph-goal-pulse 1s ease-in-out var\(--pulse-at, -3s\) 3 both/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.ph-goal-text, \.ph-goal-mark \{ animation: none/);
  assert.match(screen, /flashStyle\(`\$\{gkey\}:mark`, opts\.now, 3000, '--pulse-at'\)/);
});
test('the past is calm: done steps take their own grey-green in every theme; the current step leads with ▶', () => {
  assert.match(css, /\.ph-steps li\.is-done \{ color: var\(--ph-done/);
  for (const sel of ['.phone-frame[data-theme=grey] {', '.phone-frame[data-theme=black] {', '.phone-frame[data-skin=wasteland] {']) assert.ok(css.includes(`${sel}\n  --ph-done:`), sel);
  assert.match(screen, /x\.focus && x\.done !== 'ok' && x\.done !== 'failed' \? '▶ '/);
});

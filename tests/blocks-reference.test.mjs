// docs/BLOCKS.md is generated from the editor's own definitions (owner 2026-12-07: a reference as in the industry —
// Roblox API dump, Unity Scripting Reference): it must match the code. Update: `node scripts/blocks-reference.mjs`.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blocksReference} from '../scripts/blocks-reference.mjs';
import {toolbox} from '../public/editor/blocks.js';

test('the blocks reference is up to date with the editor', () => {
  const file = readFileSync(new URL('../docs/BLOCKS.md', import.meta.url), 'utf8');
  assert.equal(file, `${blocksReference()}\n`, 'docs/BLOCKS.md is out of date: run `node scripts/blocks-reference.mjs`');
});

test('every block of the toolbox is in the reference, with its code', () => {
  const ref = blocksReference();
  for (const c of toolbox().contents.filter(x => x.kind === 'category')) assert.ok(ref.includes(`## ${c.name}`), c.name);
  assert.ok(!/\| `qg_\w+` \|/.test(ref), 'a game block without a definition');
  assert.ok(!/\| `—` \|/.test(ref), 'a game block without code');
  assert.ok(ref.includes('`error(‹TEXT›);`') && ref.includes('`playerName()` | ✓'));
});

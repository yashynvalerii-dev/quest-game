// QER-006 (scenario department 2026-12-02): deep Blockly schemes must survive Firestore's 20-level nesting limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {questToStore, questFromStore, recipeToStore, recipeFromStore, packBlocks, unpackBlocks} from '../public/quest/store.js';

/** How deep Firestore sees it: maps and arrays count, the document root does not. */
function depth(v) {
  if (Array.isArray(v)) return 1 + Math.max(0, ...v.map(depth));
  if (v && typeof v === 'object') return 1 + Math.max(0, ...Object.values(v).map(depth));
  return 0;
}
// A chain like the scenarist's: if inside a timer handler inside if inside a loop… (each level: block → inputs → X → block)
function deepBlocks(n) {
  let b = {type: 'qg_say', inputs: {TEXT: {shadow: {type: 'text', fields: {TEXT: 'x'}}}}};
  for (let i = 0; i < n; i++) b = {type: 'controls_if', inputs: {IF0: {block: {type: 'logic_boolean', fields: {BOOL: 'TRUE'}}}, DO0: {block: b}}};
  return {languageVersion: 0, blocks: [{type: 'qg_on_start', x: 0, y: 0, inputs: {DO: {block: b}}}]};
}

test('a scheme deeper than 20 levels goes to the store flat and comes back the same', () => {
  const blocks = deepBlocks(12);
  const quest = {id: 'q-deep', title: 'd', nodes: [{id: 'n1', place: {shape: {type: 'area', rings: [[[1, 2], [3, 4]]]}}}], script: {code: 'x', blocks: {blocks}}};
  assert.ok(depth({script: quest.script}) > 20);
  const stored = questToStore(quest);
  const {ownerUid, ...rest} = stored;
  for (const [k, v] of Object.entries(rest)) if (k !== 'nodes') assert.ok(depth(v) < 20, `${k}: ${depth(v)}`);
  assert.equal(typeof stored.script.blocks.json, 'string');
  assert.deepEqual(questFromStore(stored), quest);
});

test('old documents with plain blocks are read as they are; recipes are packed too', () => {
  const old = {id: 'q-old', script: {code: 'x', blocks: {blocks: {languageVersion: 0, blocks: []}}}};
  assert.deepEqual(questFromStore(old), old);
  const recipe = {id: 'r-x-ab', blocks: deepBlocks(12).blocks[0]};
  const stored = recipeToStore(recipe);
  assert.ok(depth(stored.blocks) <= 2);
  assert.deepEqual(recipeFromStore(stored), recipe);
  assert.deepEqual(unpackBlocks(packBlocks({a: [1, [2]]})), {a: [1, [2]]});
  assert.equal(unpackBlocks({json: '{broken'}), null);
});

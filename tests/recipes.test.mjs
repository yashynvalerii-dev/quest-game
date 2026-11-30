// K5: recipes (functions of blocks) and the library — public/editor/recipes.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRecipe, checkRecipe, toFile, fromFile, installPlan, blockForQuest, updateInWorkspace, byUniverse, recipeId, origin} from '../public/editor/recipes.js';

const def = {type: 'procedures_defnoreturn', id: 'abc', x: 10, y: 20, fields: {NAME: 'торговать'},
  extraState: {params: [{name: 'npc', id: 'p1'}, {name: 'price', id: 'p2'}]}, inputs: {STACK: {block: {type: 'qg_say', inputs: {}}}}};

test('a recipe from a function block: name, parameters, no position', () => {
  const r = makeRecipe(def, {title: 'Торговец', universe: 'fantasy', text: 'Покупает и продаёт', icon: '🧙'}, );
  assert.equal(r.name, 'торговать');
  assert.deepEqual(r.params, ['npc', 'price']);
  assert.equal(r.blocks.x, undefined);
  assert.equal(r.blocks.id, undefined);
  assert.match(r.id, /^r-torgovec-[a-z0-9]+$/);
  assert.deepEqual(checkRecipe(r), []);
  assert.throws(() => makeRecipe({type: 'qg_say'}, {title: 'x'}));
  assert.equal(recipeId('Аномалия «жарка»', () => 'zz'), 'r-anomaliya-zharka-zz');
});

test('files: round trip; broken files are refused with a reason', () => {
  const r = makeRecipe(def, {title: 'Торговец'});
  assert.deepEqual(fromFile(toFile(r)), r);
  assert.throws(() => fromFile('{'), e => e.code === 'recipe/format');
  assert.throws(() => fromFile(JSON.stringify({...r, universe: 'mars'})), e => e.code === 'recipe/universe');
  assert.throws(() => fromFile(JSON.stringify({...r, name: 'other'})), e => e.code === 'recipe/blocks');
});

test('into a quest: new, the same, an update, a name clash; the copy knows where it came from', () => {
  const r1 = makeRecipe(def, {id: 'r-trader-1', title: 'Торговец'});
  const r2 = {...r1, version: 2};
  assert.equal(installPlan([], r1), 'new');
  const placed = blockForQuest(r1, {x: 5, y: 6});
  assert.deepEqual(origin(placed.data), {recipe: 'r-trader-1', version: 1});
  const defs = [{name: 'торговать', data: placed.data}];
  assert.equal(installPlan(defs, r1), 'same');
  assert.equal(installPlan(defs, r2), 'update');
  assert.equal(installPlan([{name: 'торговать', data: null}], r1), 'clash');
  const saved = {blocks: {languageVersion: 0, blocks: [{...placed, id: 'keep'}, {type: 'qg_on_start', x: 0, y: 0}]}};
  const next = updateInWorkspace(saved, r2);
  assert.deepEqual(origin(next.blocks.blocks[0].data), {recipe: 'r-trader-1', version: 2});
  assert.deepEqual([next.blocks.blocks[0].x, next.blocks.blocks[0].id], [5, 'keep']);
  assert.equal(updateInWorkspace({blocks: {blocks: []}}, r2), null);
});

test('the library by universe, newest version of each recipe', () => {
  const a = makeRecipe(def, {id: 'r-trader-1', title: 'Торговец', universe: 'fantasy'});
  const groups = byUniverse([a, {...a, version: 3}, makeRecipe(def, {id: 'r-lock-1', title: 'Кодовый замок', universe: 'common'})]);
  assert.deepEqual(groups.map(g => [g.universe, g.recipes.map(r => `${r.id}@${r.version}`)]), [['common', ['r-lock-1@1']], ['fantasy', ['r-trader-1@3']]]);
});

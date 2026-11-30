// K5 — recipes and libraries (owner «да» 2026-11-30; as GDevelop extensions / Scratch «Мои блоки»): a recipe is a
// Blockly function (procedures_defnoreturn / procedures_defreturn) with parameters, plus a title, an icon, a universe
// and a description. Only behaviour: characters, zones, items are passed as parameters. A quest gets a COPY of the
// recipe (the function block carries {recipe, version} in its data), so a changed library never breaks a quest;
// a newer version is offered as an update. Pure; tests: tests/recipes.test.mjs.

export const RECIPE_FORMAT = 'quest-game/recipe';
export const UNIVERSES = Object.freeze(['common', 'stalker', 'fantasy', 'detective', 'pirates', 'scifi']);
export const RECIPE_LIMITS = Object.freeze({title: 80, text: 1000, blocksChars: 60000, recipes: 500});
const ID_RE = /^r-[a-z0-9-]{3,40}$/;

const isDef = b => typeof b?.type === 'string' && /^procedures_def(no)?return$/.test(b.type);
/** A recipe's function: its name and the names of its parameters. */
export function signature(block) {
  if (!isDef(block)) return null;
  return {name: String(block.fields?.NAME ?? ''), params: (block.extraState?.params || []).map(p => String(p.name))};
}

/** A new id from the title: latin letters of the title + a random tail (r-trader-k3x9). */
export function recipeId(title, rnd = () => Math.random().toString(36).slice(2, 6)) {
  const TR = {а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'};
  const slug = String(title || '').toLowerCase().split('').map(c => TR[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  return `r-${slug || 'recipe'}-${rnd()}`;
}

/** The function block (Blockly JSON of one top block, x/y/id dropped) + the organizer's words → a recipe. */
export function makeRecipe(block, {id, title, icon = '🧩', universe = 'common', text = '', version = 1}) {
  const sig = signature(block);
  if (!sig) throw new Error('not a function block');
  const {x, y, id: _bid, data: _data, ...rest} = block;
  return {format: RECIPE_FORMAT, v: 1, id: id || recipeId(title), title: String(title || sig.name).slice(0, RECIPE_LIMITS.title), icon,
    universe: UNIVERSES.includes(universe) ? universe : 'common', text: String(text || '').slice(0, RECIPE_LIMITS.text), version,
    name: sig.name, params: sig.params, blocks: rest};
}

/** → [codes]; empty = fine. */
export function checkRecipe(r) {
  const out = [];
  if (r?.format !== RECIPE_FORMAT || r.v !== 1) out.push('format');
  if (!ID_RE.test(String(r?.id))) out.push('id');
  if (typeof r?.title !== 'string' || !r.title.trim() || r.title.length > RECIPE_LIMITS.title) out.push('title');
  if (!UNIVERSES.includes(r?.universe)) out.push('universe');
  if (typeof r?.text !== 'string' || r.text.length > RECIPE_LIMITS.text) out.push('text');
  if (!Number.isInteger(r?.version) || r.version < 1) out.push('version');
  if (!signature(r?.blocks) || signature(r.blocks).name !== r.name) out.push('blocks');
  else if (JSON.stringify(r.blocks).length > RECIPE_LIMITS.blocksChars) out.push('size');
  return out;
}

export const toFile = r => `${JSON.stringify(r, null, 1)}\n`;
/** A recipe file → the recipe, or throws {code: 'recipe/<problem>'}. */
export function fromFile(text) {
  let r;
  try { r = JSON.parse(text); } catch { throw Object.assign(new Error('not JSON'), {code: 'recipe/format'}); }
  const bad = checkRecipe(r);
  if (bad.length) throw Object.assign(new Error(bad.join(', ')), {code: `recipe/${bad[0]}`});
  return r;
}

/**
 * What putting a recipe into a quest means, given the function blocks already there ([{name, data}] — data is the
 * block's data string): 'new' | 'same' (this version is there) | 'update' (an older version is there) |
 * 'clash' (a function of the same name that is not this recipe).
 */
export function installPlan(defs, recipe) {
  const mine = defs.find(d => origin(d.data)?.recipe === recipe.id);
  if (mine) return (origin(mine.data).version >= recipe.version) ? 'same' : 'update';
  return defs.some(d => d.name === recipe.name) ? 'clash' : 'new';
}
export function origin(data) {
  try { const o = JSON.parse(data || 'null'); return o && typeof o.recipe === 'string' ? o : null; } catch { return null; }
}
/** The block JSON to put into a quest: the recipe's function marked with where it came from. */
export const blockForQuest = (recipe, at = {}) => ({...recipe.blocks, ...at, data: JSON.stringify({recipe: recipe.id, version: recipe.version})});

/** Replace an older copy inside a saved workspace (Blockly JSON) by the recipe's new version, at the same place. */
export function updateInWorkspace(saved, recipe) {
  const ws = structuredClone(saved);
  const list = ws?.blocks?.blocks || [];
  const i = list.findIndex(b => origin(b.data)?.recipe === recipe.id);
  if (i < 0) return null;
  list[i] = blockForQuest(recipe, {x: list[i].x, y: list[i].y, id: list[i].id});
  return ws;
}

/** Library list grouped by universe, newest version of each id: [{universe, recipes: [...]}] in UNIVERSES order. */
export function byUniverse(recipes) {
  const best = new Map();
  for (const r of recipes || []) if (!best.has(r.id) || best.get(r.id).version < r.version) best.set(r.id, r);
  return UNIVERSES.map(u => ({universe: u, recipes: [...best.values()].filter(r => r.universe === u).sort((a, b) => a.title.localeCompare(b.title, 'ru'))}))
    .filter(g => g.recipes.length);
}

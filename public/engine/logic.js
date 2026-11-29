// Formulas and conditions of the scenario language (docs/SCENARIO_LANGUAGE.md, K1): the JsonLogic standard
// (public/vendor/json-logic.js). A formula is data, not code: checked before the game, safe on the phone.
// The data a formula sees: the player's variables by id ({"var": "money"}). Pure; tests/logic.test.mjs.
import jsonLogic from '../vendor/json-logic.js';

/** Operations a scenario may use (the standard set without "log"). */
export const LOGIC_OPS = Object.freeze(['var', 'missing', 'missing_some', 'if', '?:', '==', '===', '!=', '!==', '!', '!!', 'or', 'and',
  '>', '>=', '<', '<=', 'max', 'min', '+', '-', '*', '/', '%', 'map', 'reduce', 'filter', 'all', 'none', 'some', 'merge', 'in', 'cat', 'substr']);
// In these the second (and third) argument runs per list item: {"var": ""} is the item, not a variable.
const PER_ITEM = new Set(['map', 'reduce', 'filter', 'all', 'none', 'some']);

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Is this value a formula (one key, a known operation)? Plain values (numbers, texts, lists) are not. */
export function isLogic(v) {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  return keys.length === 1 && LOGIC_OPS.includes(keys[0]);
}

/** Value of a formula (or the plain value itself). Errors give null — never thrown at the player. */
export function calc(expr, vars = {}) {
  if (!isLogic(expr)) return expr;
  try { return jsonLogic.apply(expr, {...vars}); } catch { return null; }
}

/** A formula as a condition: JsonLogic truthiness ("0", [] and "" are false). */
export function truthy(expr, vars = {}) {
  return jsonLogic.truthy(calc(expr, vars));
}

/**
 * Check a formula before the game: known operations only, variables declared (vars: Set of ids), depth limited.
 * → list of problems [{code, op?, id?}] (empty = fine).
 */
export function checkLogic(expr, vars, depth = 0, perItem = false) {
  const out = [];
  if (depth > 30) return [{code: 'logic.too-deep'}];
  if (Array.isArray(expr)) { for (const x of expr) out.push(...checkLogic(x, vars, depth + 1, perItem)); return out; }
  if (!isObj(expr)) return out;
  const keys = Object.keys(expr);
  if (keys.length !== 1 || !LOGIC_OPS.includes(keys[0])) return [{code: 'logic.unknown-op', op: keys.join(',')}];
  const op = keys[0];
  const args = Array.isArray(expr[op]) ? expr[op] : [expr[op]];
  if (op === 'var') {
    const name = args[0];
    if (!perItem && typeof name === 'string' && name !== '' && !vars.has(name.split('.')[0])) out.push({code: 'var.unknown', id: name});
    if (typeof name !== 'string' && typeof name !== 'number' && !isLogic(name)) out.push({code: 'logic.bad-var'});
    return out;
  }
  args.forEach((a, i) => out.push(...checkLogic(a, vars, depth + 1, perItem || (PER_ITEM.has(op) && i > 0))));
  return out;
}

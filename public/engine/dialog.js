// Dialogues of characters (owner 2026-12-06: «Да, Ink — берём проверенные решения»): written in Ink (inkle, MIT),
// run by inkjs 2.4.0 (MIT, public/vendor/inkjs). A character's dialogue is plain Ink text; the game's functions are
// open to it as EXTERNAL functions (has, give, take, get, set, add, sound, countOf, takeOf, points, spawn). The engine
// keeps each character's Ink state (visits, Ink variables, where the talk stopped) in the game state, so a talk
// survives a reload, works offline and replays the same (Ink's random is seeded from the game).
import {Compiler, Story} from '../vendor/inkjs/ink-full.js';

export const TALK = 'talk';
export const DIALOG_LIMIT = 20000;
/** Game functions a dialogue may call (the same as in the blocks). */
export const DIALOG_API = Object.freeze(['has', 'give', 'take', 'get', 'set', 'add', 'sound', 'countOf', 'takeOf', 'points', 'spawn', 'playerName', 'playerTeam', 'taskOpen', 'zoneState', 'zoneLocked', 'setZoneState', 'showOnMap']);
const ARITY = {set: 'a, b', add: 'a, b', takeOf: 'a, b', points: 'a, b', spawn: 'a, b', playerName: '', playerTeam: '', setZoneState: 'a, b'};
const ENTRY = '__talk'; // every talk starts at the top of the text
const MAX_LINES = 60;

const compiled = new Map(); // source → {json, errors, warnings}

// Ink's own words and functions: a scenario function of this name stays out of dialogues
const INK_WORDS = new Set(['and', 'or', 'not', 'mod', 'has', 'hasnt', 'true', 'false', 'else', 'return', 'temp', 'ref', 'function', 'stopping',
  'cycle', 'shuffle', 'once', 'done', 'end', 'DONE', 'END', 'VAR', 'CONST', 'LIST', 'EXTERNAL', 'INCLUDE', 'RANDOM', 'SEED_RANDOM', 'CHOICE_COUNT',
  'TURNS', 'TURNS_SINCE', 'READ_COUNT', 'INT', 'FLOOR', 'CEILING', 'FLOAT', 'POW', 'MIN', 'MAX', 'LIST_COUNT', 'LIST_MIN', 'LIST_MAX',
  'LIST_ALL', 'LIST_INVERT', 'LIST_RANDOM', 'LIST_VALUE', 'LIST_RANGE']);
/** The scenario's functions a dialogue can call: [{name, params}] from scriptFunctions(); not the game's, not Ink's words. */
export function dialogFunctions(functions = []) {
  return (functions || []).filter(f => /^[A-Za-z_][A-Za-z0-9_]*$/.test(f?.name ?? '') && !DIALOG_API.includes(f.name) && !INK_WORDS.has(f.name));
}

// the game's functions that only read (D-035): Ink may call them while it builds text and answer labels
export const DIALOG_PURE = Object.freeze(['has', 'get', 'countOf', 'playerName', 'playerTeam', 'taskOpen', 'zoneState', 'zoneLocked']);

function prelude(source, functions) {
  const declared = new Set([...String(source).matchAll(/^\s*EXTERNAL\s+([A-Za-z_]\w*)/gm)].map(m => m[1]));
  const letters = n => Array.from({length: n}, (_, i) => `a${i + 1}`).join(', ');
  return [...DIALOG_API.filter(n => !declared.has(n)).map(n => `EXTERNAL ${n}(${ARITY[n] ?? 'a'})`),
    ...dialogFunctions(functions).filter(f => !declared.has(f.name)).map(f => `EXTERNAL ${f.name}(${letters(f.params.length)})`)];
}

/**
 * Ink text → {json, errors: [«line N: …»], warnings}; cached by text. functions — the scenario's own (scriptFunctions):
 * Ink checks their names and the number of arguments while compiling (an unknown one is an error right away).
 */
export function compileDialog(source, functions = []) {
  const src = String(source ?? '');
  const key = `${dialogFunctions(functions).map(f => `${f.name}/${f.params.length}`).join(',')}\u0000${src}`;
  if (compiled.has(key)) return compiled.get(key);
  const head = prelude(src, functions);
  // the text's top becomes a knot of its own: each talk starts there, the knots below stay reachable by name
  const lines = src.split('\n');
  const firstKnot = lines.findIndex(l => /^\s*={2,}/.test(l));
  const top = firstKnot < 0 ? lines : lines.slice(0, firstKnot);
  const rest = firstKnot < 0 ? [] : lines.slice(firstKnot);
  const decl = top.filter(l => /^\s*(VAR|CONST|EXTERNAL|LIST|INCLUDE)\b/.test(l));
  const body = top.map(l => (/^\s*(VAR|CONST|EXTERNAL|LIST|INCLUDE)\b/.test(l) ? '' : l));
  const text = [...head, ...decl, '-> DONE', `=== ${ENTRY} ===`, ...body, '- -> END', ...rest].join('\n');
  const shift = head.length + decl.length + 2; // the scenarist's line N is line N + shift here
  const fix = msg => String(msg).replace(/^(ERROR|WARNING|TODO):\s*/, '').replace(/line (\d+)/, (_, n) => `line ${Math.max(1, Number(n) - shift)}`);
  const c = new Compiler(text);
  let json = null;
  try { const story = c.Compile(); json = c.errors.length ? null : story?.ToJson() ?? null; } catch (e) { if (!c.errors.length) c.errors.push(String(e?.message || e)); }
  const out = {json, errors: c.errors.map(fix), warnings: c.warnings.map(fix)};
  if (compiled.size > 200) compiled.clear();
  compiled.set(key, out);
  return out;
}

/**
 * A dialogue to run: saved Ink state (or null), the game functions, a seed. → {start(), choose(i), lines, choices, state}
 * call(name, args) runs a game function; it may throw (the talk then stops with the error).
 */
export function openDialog(source, {saved = null, call, seed = 1, functions = []}) {
  const c = compileDialog(source, functions);
  if (!c.json) throw Object.assign(new Error(c.errors[0] || 'dialog'), {code: 'dialog/compile'});
  const story = new Story(c.json);
  // lookaheadSafe (Ink's own contract, D-035): true only for functions that only read — they may run while Ink builds
  // text and answer labels, even several times; an action (buy) is false: it runs once, on its own «~» line
  for (const name of DIALOG_API) story.BindExternalFunction(name, (...args) => call(name, args), DIALOG_PURE.includes(name));
  for (const f of dialogFunctions(functions)) story.BindExternalFunction(f.name, (...args) => call(f.name, args), Boolean(f.pure));
  if (saved) story.state.LoadJson(saved); else story.state.storySeed = seed % 100000;
  const run = () => {
    const lines = [];
    while (story.canContinue && lines.length < MAX_LINES) {
      const l = story.Continue().trim();
      if (l) lines.push(l);
    }
    if (story.state.hasError) throw Object.assign(new Error(story.state.currentErrors?.[0] || 'ink error'), {code: 'dialog/run'});
    return {lines, choices: story.currentChoices.map(x => x.text), state: story.state.ToJson()};
  };
  return {
    start() { story.ChoosePathString(ENTRY); return run(); },
    choose(i) { story.ChooseChoiceIndex(i); return run(); },
  };
}

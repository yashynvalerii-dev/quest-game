// The scenario script: JavaScript that talks to the game through the game API (docs/SCENARIO_LANGUAGE.md),
// written as Blockly blocks or as code — run in the JS-Interpreter sandbox (public/vendor/js-interpreter.js):
// no access to the phone, the network or the page; a step limit stops endless loops.
//
// Memory lives in the game, not in the script: every run starts a fresh sandbox, the top level only registers
// handlers (onStart, onDone…), and handlers keep what they need in game variables (get / set). So a reload in the
// middle of a game continues exactly — nothing of the script has to be saved. JavaScript ES5 (var, function).
// Pure as far as the engine is concerned; tests: tests/script.test.mjs.
import Interpreter from '../vendor/js-interpreter.js';

export const SCRIPT_LIMITS = Object.freeze({code: 50000, steps: 200000, runs: 50, memory: 20000});

/** Events a handler can listen to: API name → engine note type (the note's node is the step id). */
export const SCRIPT_EVENTS = Object.freeze({
  onStart: 'start',        // the player started the quest
  onOpen: 'opened',        // a step opened
  onArrive: 'arrived',     // the player is at a step's place
  onLeave: 'left',         // …and left it
  onDone: 'completed',     // a task is done
  onWrong: 'wrong',        // a wrong answer or code
  onFinish: 'finished',    // a finish step reached
  onGet: 'item-got',       // K2: an item came into the backpack (the «step» is the item id)
  onLose: 'item-lost',     // …and left it
  onAnswer: 'answered',
  onEnter: 'zone-in',      // K3: the player came into a zone (the «step» is the zone id)
  onExit: 'zone-out',      // …and left it
  onItemEnter: 'item-zone-in',  // D-041: a thing came into a zone (the «step» is the zone; the handler gets the thing)
  onItemExit: 'item-zone-out',  // …and left it (taken, moved, destroyed)
  onTimer: 'timer',        // a timer of the script rang (the «step» is the timer's name)
  onCommand: 'command',
  onActivityStart: 'activity-started', // Free Play 2б: an activity started (the «step» is the activity id)
  onActivityEnd: 'activity-ended',     // …ended: the handler gets «done» or «failed»
  onSignal: 'signal',      // П3: a signal of the scenario itself — signal(name, data); the handler gets the data
  onPing: 'pinged',        // a team ping arrived (the «step» is its kind: here / danger / found / help; the handler gets who)
  onMinigameEnd: 'minigame-ended', // a mini-game ended (the «step» is its name; the handler gets solved / gaveup / stopped)
  onDialogEnd: 'dialog-ended', // a talk with a character ended (the «step» is the character)
  onHand: 'hand',          // D-079: the player took a thing in hand or put it away (the «step» is the thing; the handler gets it, or null)
  onClose: 'popup-closed', // the player closed a message on the screen (the «step» is its name)    // K4: a button of a character / item — onCommand(obj, command, function (target) {…})    // the player answered ask(name, …): the «step» is the question's name, the handler gets the answer
});

/**
 * The game API that only reads (D-035, «Pure» as Unreal's BlueprintPure, C#'s [Pure]): a function marked pure(name) may
 * call only these; anything else — and a change of the code's own variables — is an error (nothing changes: D-034).
 */
export const READ_API = Object.freeze(['get', 'now', 'has', 'whereIs', 'backpack', 'prop', 'itemTitle', 'inZone', 'timeLeft', 'isNear',
  'templateOf', 'activityState', 'activityPoints', 'activityTime', 'itemIcon', 'itemText', 'countOf', 'distanceTo', 'itemsIn', 'itemsOf',
  'propNames', 'zones', 'characters', 'playerName', 'playerTeam', 'minigameOpen', 'taskOpen', 'zoneState', 'zoneLocked', 'error', 'inHand']);

/** Actions the API offers inside handlers (see makeApi in game.js). */
export const SCRIPT_ACTIONS = Object.freeze(['get', 'set', 'add', 'say', 'points', 'open', 'random', 'now',
  'give', 'take', 'place', 'has', 'whereIs', 'backpack', 'prop', 'setProp', 'itemTitle', 'ask', 'unask', 'inZone', 'timer', 'stopTimer', 'timeLeft',
  'show', 'hide', 'moveTo', 'isNear', 'enableCommand', 'disableCommand', 'setCommand', 'popup', 'closePopup', 'spawn', 'destroy', 'templateOf', 'endGame',
  'startActivity', 'finishActivity', 'failActivity', 'activityState', 'activityPoints', 'activityTime',
  'showIndicator', 'hideIndicator', 'indicatorColor', 'indicatorMax',
  'enableInvite', 'disableInvite', 'mapOff', 'mapOn', 'mapBasemaps', 'trailOff', 'trailOn', 'tabHint', 'zoneTitle', 'mapButtonOff', 'mapButtonOn', 'enableZone', 'disableZone', 'showZone', 'hideZone', 'fogOn', 'fogOff', 'fogReveal', 'fogKnown',
  'setItemTitle', 'setItemIcon', 'setItemText', 'setItemHidden', 'itemIcon', 'itemText', 'countOf', 'takeOf', 'sound', 'talk', 'navigate', 'navOff', 'course', 'courseOff', 'distanceTo', 'showMates', 'allowPings', 'itemsIn', 'itemsOf', 'propNames', 'zones', 'characters', 'log', 'signal', 'playerName', 'playerTeam', 'error', 'minigame', 'stopMinigame', 'minigameOpen', 'completeTask', 'taskOpen', 'setProgress', 'setTaskText', 'setStepResult', 'setZoneState', 'zoneState', 'lockZone', 'unlockZone', 'zoneLocked', 'inHand']);

// onFinish(f) — any finish; onFinish("finishStep", f) — that finish only (an activity's own end). Before 2026-12-30
// the step form registered the step's name as the handler: «__qgHandlers[N] is not a function» (scenarist's demo 19.12).
const PRELUDE = Object.entries(SCRIPT_EVENTS).map(([name, type]) => (name === 'onStart'
  ? `function ${name}(f) { __qgOn('${type}', null, f); }`
  : name === 'onCommand' // the «step» of a command is «object>command»
    ? `function onCommand(o, c, f) { if (typeof o === 'function') { f = o; o = null; } else if (typeof c === 'function') { f = c; c = null; } __qgOn('${type}', o === null ? null : (c === null ? String(o) + '>' : String(o) + '>' + String(c)), f); }`
  : `function ${name}(step, f) { if (typeof step === 'function') { f = step; step = null; } __qgOn('${type}', step, f); }`)).join('\n')
  // every chance is the game's repeatable one: Blockly's «случайное целое от … до …» calls Math.random (owner 2026-12-06)
  + '\nMath.random = function () { return random(); };'
  // П2 tables («ключ → значение», like DataTable / a dictionary): helpers the «Таблицы» blocks use
  + '\nfunction __qgPairs(l) { var o = {}; for (var i = 0; l && i < l.length; i++) { if (l[i] && l[i].length) o[String(l[i][0])] = l[i][1]; } return o; }'
  + '\nfunction __qgGet(t, k) { return t && Object.prototype.hasOwnProperty.call(t, String(k)) ? t[String(k)] : null; }'
  + '\nfunction __qgSet(t, k, v) { if (t && typeof t === "object") t[String(k)] = v; }'
  + '\nfunction __qgDel(t, k) { if (t && typeof t === "object") delete t[String(k)]; }'
  // «только чтение» (owner 2026-12-07, D-035): pure("price") — the function only reads, Ink may use it in text and labels
  + '\nfunction pure(name) { __qgMeta("pure", String(name)); }'
  + '\nvar __qgHandlers = [];\nfunction __qgOn(type, step, f) { if (typeof f !== "function") throw new TypeError("on…(" + (step === null ? "" : JSON.stringify(String(step)) + ", ") + "…): the last argument must be a function"); __qgHandlers.push(f); __qgMeta(type, step === null ? null : String(step)); }\n';

// the prelude's own functions (onStart…, __qg…) are not the scenarist's
const PRELUDE_FUNCS = new Set([...PRELUDE.matchAll(/function (\w+)/g)].map(m => m[1]));

function sandbox(code, init) {
  return new Interpreter(`${PRELUDE}\n${code}`, init);
}

function runLimited(interp, budget) {
  let steps = 0;
  // the message names the limit (scenarist's letter 2026-12-17: «too long» read as the code's length, not its work)
  while (interp.step()) { if (++steps > budget.left) throw Object.assign(new Error(`too long: more than ${SCRIPT_LIMITS.steps} steps in one event — move work out of the top level and loops`), {code: 'script/too-long'}); }
  budget.left -= steps;
}

/** The script's top-level variables (not functions, not the engine's own «__qg…»). */
function topVars(interp) {
  const names = [];
  for (const node of interp.ast?.body || []) {
    if (node.type !== 'VariableDeclaration') continue;
    for (const d of node.declarations) if (d.id?.name && !d.id.name.startsWith('__qg')) names.push(d.id.name);
  }
  return [...new Set(names)];
}
/** The scenarist's own top-level functions (blocks «Функции» / «Библиотека», or code): [{name, params: [names]}]. */
function ownFunctions(interp) {
  return (interp.ast?.body || []).filter(n => n.type === 'FunctionDeclaration' && n.id?.name && !PRELUDE_FUNCS.has(n.id.name) && !n.id.name.startsWith('__qg'))
    .map(n => ({name: n.id.name, params: n.params.map(p => p.name)}));
}
/** The scenario's own functions (for Ink dialogues and the editor's list); none while the script has an error. */
export function scriptFunctions(code) {
  const meta = inspectScript(code);
  return meta.ok ? meta.functions || [] : [];
}
/** Only what can be kept (JSON) and not too big: a value that is not — is forgotten, not an error. */
function remembered(kept) {
  const out = {};
  for (const [k, v] of Object.entries(kept)) {
    if (v === undefined) continue;
    try { const s = JSON.stringify(v); if (s !== undefined && s.length <= SCRIPT_LIMITS.memory) out[k] = JSON.parse(s); } catch { /* cyclic: forgotten */ }
  }
  return out;
}
const plain = step => (step === null || step === undefined ? step : String(step).replace(/#\d+/g, ''));
const metaCache = new Map(); // code → {handlers: [{type, step}], error}

/** Syntax and registration check, no game needed: → {ok, handlers: [{type, step}], error?: {code, message, line?}} */
export function inspectScript(code) {
  if (typeof code !== 'string' || !code.trim()) return {ok: true, handlers: []};
  if (metaCache.has(code)) return metaCache.get(code);
  const handlers = [];
  let out;
  try {
    if (code.length > SCRIPT_LIMITS.code) throw Object.assign(new Error('too big'), {code: 'script/too-big'});
    const interp = sandbox(code, (it, global) => {
      it.setProperty(global, '__qgMeta', it.createNativeFunction((type, step) => { handlers.push({type, step: step ?? null}); }));
      for (const name of SCRIPT_ACTIONS) {
        it.setProperty(global, name, it.createNativeFunction(() => { it.throwException(it.ERROR, `${name}() works only inside onStart, onDone…`); }));
      }
    });
    const functions = ownFunctions(interp); // before the run: the interpreter consumes its tree
    runLimited(interp, {left: SCRIPT_LIMITS.steps});
    const pure = new Set(handlers.filter(h => h.type === 'pure').map(h => h.step));
    for (const f of functions) if (pure.has(f.name)) f.pure = true;
    out = {ok: true, handlers: handlers.filter(h => h.type !== 'pure'), functions, pure: [...pure]};
  } catch (e) {
    out = {ok: false, handlers, functions: [], error: {code: e.code || (e instanceof SyntaxError ? 'script/syntax' : 'script/error'), message: String(e.message || e).slice(0, 200),
      line: e.loc?.line}};
  }
  if (metaCache.size > 50) metaCache.clear();
  metaCache.set(code, out);
  return out;
}

/**
 * Run the handlers for these triggers ([{type, step}]) — e.g. after the engine's notes.
 * api: {get, set, add, say, points, open, random, now} — native functions acting on the game state.
 * onRun(trigger): called before each handler run (the engine keeps the event's context, e.g. the character pressed).
 * onTriggers(cb): handlers may cause new triggers (open → opened); the engine feeds them back through `more()`.
 * → {runs, error?}
 */
export function runScript(code, api, triggers, {more = () => [], memory = null, onRun = () => {}} = {}) {
  const meta = inspectScript(code);
  if (!meta.ok || !meta.handlers.length) return {runs: 0, error: meta.ok ? null : meta.error};
  const matches = t => meta.handlers.map((h, i) => ({h, i})).filter(({h}) => h.type === t.type && (h.step === null || [t.step, plain(t.step), t.alias].filter(x => x !== undefined).some(x => h.step === x
    || (h.step.endsWith('>') && String(x).startsWith(h.step))))); // onCommand(obj, f): every command of the object;
// a copy «kit#3» answers to the handlers of its template «kit» too
  const queue = [...triggers];
  if (!queue.some(t => matches(t).length)) return {runs: 0}; // nothing listens: no sandbox at all (most GPS ticks)
  const kept = {};
  const interp = liveSandbox(code, api, memory, kept);
  const budget = {left: SCRIPT_LIMITS.steps};
  let runs = 0, current = null; // current: the event being handled, for the error message
  const globals = memory ? topVars(interp) : [];
  try {
    wake(interp, budget, globals, memory);
    while (queue.length) {
      const t = queue.shift();
      current = t;
      for (const {i} of matches(t)) {
        if (++runs > SCRIPT_LIMITS.runs) throw Object.assign(new Error('too many handler runs'), {code: 'script/too-many'});
        onRun(t); // the engine learns which event this handler answers (D-056: who is speaking in ask())
        interp.appendCode(`__qgHandlers[${i}](${JSON.stringify(t.arg !== undefined ? t.arg : t.step)}${t.arg2 !== undefined ? `, ${JSON.stringify(t.arg2)}` : ''});`);
        runLimited(interp, budget);
        queue.push(...more());
      }
    }
    sleep(interp, budget, globals, memory, kept);
    return {runs};
  } catch (e) {
    const at = current ? ` (${current.type}${current.step ? ` ${current.step}` : ''})` : ' (top level)';
    return {runs, error: {code: e.code || 'script/error', message: `${String(e.message || e).slice(0, 200)}${at}`}};
  }
}

// A sandbox with the game API and the script's memory (П2): the top-level variables come back before, are kept after.
function liveSandbox(code, api, memory, kept) {
  return sandbox(code, (it, global) => {
    it.setProperty(global, '__qgMeta', it.createNativeFunction(() => {}));
    // П2 (owner 2026-12-06): the script's own variables remember between events, as in Scratch — top-level vars are kept
    // in the game state (JSON values: numbers, texts, lists, tables) and come back before the next event
    it.setProperty(global, '__qgLoad', it.createNativeFunction(name => it.nativeToPseudo(memory?.load()?.[name] ?? null)));
    it.setProperty(global, '__qgSave', it.createNativeFunction((name, value) => { if (memory) kept[name] = it.pseudoToNative(value); }));
    for (const name of SCRIPT_ACTIONS) {
      it.setProperty(global, name, it.createNativeFunction((...args) => {
        try { return it.nativeToPseudo(api[name](...args.map(a => it.pseudoToNative(a)))); }
        catch (e) { it.throwException(it.ERROR, String(e?.message || e)); }
      }));
    }
  });
}
function wake(interp, budget, globals, memory) {
  runLimited(interp, budget); // the top level: registers the handlers again
  const saved = memory?.load() || {};
  const back = globals.filter(n => Object.hasOwn(saved, n));
  if (back.length) { interp.appendCode(back.map(n => `${n} = __qgLoad(${JSON.stringify(n)});`).join('\n')); runLimited(interp, budget); }
}
function sleep(interp, budget, globals, memory, kept) {
  if (!globals.length) return;
  interp.appendCode(globals.map(n => `__qgSave(${JSON.stringify(n)}, typeof ${n} === 'function' ? null : ${n});`).join('\n'));
  runLimited(interp, budget);
  memory.save(remembered(kept));
}

/**
 * The scenario's own functions called from outside — from an Ink dialogue (owner 2026-12-07: «делаем по стандартам
 * игровой индустрии»: Ink speaks, the game's code keeps the rules — Ink EXTERNAL functions, as in inkle's games).
 * One sandbox for a whole dialogue step: call(name, args) → the function's result (number, text, yes/no or null);
 * close() keeps the script's memory. A function that is not the scenario's own, an error, a table or list as the
 * result — throw (the talk stops with the error: a missing price never becomes a free thing).
 */
// The read-only sandboxes of pure functions, by script (a few scripts at most: the edited quest and the lab's)
const pureBoxes = new Map();
function pureSandbox(code, budget) {
  if (pureBoxes.has(code)) return pureBoxes.get(code);
  const box = {api: null, view: {}, init: {}, vars: [], it: null};
  const seen = {};
  const fail = n => () => { throw Object.assign(new Error(`only reads, but calls ${n}()`), {code: 'script/pure-write'}); };
  const readOnly = Object.fromEntries(SCRIPT_ACTIONS.map(n => [n, READ_API.includes(n) ? (...a) => box.api[n](...a) : fail(n)]));
  box.it = liveSandbox(code, readOnly, {load: () => box.view, save: () => {}}, seen);
  box.vars = topVars(box.it);
  box.look = b => {
    if (!box.vars.length) return '';
    for (const k of Object.keys(seen)) delete seen[k];
    box.it.appendCode(box.vars.map(n => `__qgSave(${JSON.stringify(n)}, typeof ${n} === 'function' ? null : ${n});`).join('\n'));
    runLimited(box.it, b);
    return JSON.stringify(remembered(seen));
  };
  runLimited(box.it, budget); // the top level: the variables' first values
  box.init = JSON.parse(box.look(budget) || '{}');
  if (pureBoxes.size >= 4) pureBoxes.clear();
  pureBoxes.set(code, box);
  return box;
}

export function scriptSession(code, api, {memory = null} = {}) {
  const own = new Map(scriptFunctions(code).map(f => [f.name, f]));
  const kept = {};
  let interp = null;
  let globals = [];
  const budget = {left: SCRIPT_LIMITS.steps};
  const fail = (message, code = 'script/error') => Object.assign(new Error(String(message).slice(0, 300)), {code});
  const result = (it, name) => {
    const v = it.pseudoToNative(it.getProperty(it.globalObject, '__qgRet'));
    if (v === undefined || v === null) return null;
    if (['number', 'string', 'boolean'].includes(typeof v)) return typeof v === 'number' && !Number.isFinite(v) ? null : v;
    throw fail(`${name}: returns a list or a table — a dialogue takes a number, a text or yes/no`, 'script/bad-result');
  };
  const invoke = (it, name, args) => { it.appendCode(`__qgRet = ${name}(${args.map(a => JSON.stringify(a ?? null)).join(', ')});`); runLimited(it, budget); };
  // a pure function (D-035): a read-only sandbox, kept for this script (pureSandbox) — Ink may call prices many times
  // while it builds a menu, and a new sandbox costs milliseconds; before each call every code variable comes back from
  // the game's current memory (what the actions of this step changed is seen), after it they are compared
  function callPure(name, args) {
    if (interp && memory) sleep(interp, budget, globals, memory, kept); // what the actions of this step changed is seen
    const box = pureSandbox(code, budget);
    box.api = api;
    box.view = {...box.init, ...(memory?.load() || {})};
    // every variable as the game has it now: from the memory, else its first value, else undefined (as in a new run)
    if (box.vars.length) { box.it.appendCode(box.vars.map(n => (Object.hasOwn(box.view, n) ? `${n} = __qgLoad(${JSON.stringify(n)});` : `${n} = undefined;`)).join('\n')); runLimited(box.it, budget); }
    const it = box.it;
    const look = () => box.look(budget);
    pureBoxes.delete(code); // a failed call leaves no half-run sandbox behind
    const before = look();
    try { invoke(it, name, args); } catch (e) {
      throw /only reads/.test(String(e?.message)) ? fail(String(e.message).replace(/^\w+: /, ''), 'script/pure-write') : e;
    }
    if (look() !== before) throw fail('only reads, but changes the code\'s own variables', 'script/pure-write');
    const v = result(it, name);
    pureBoxes.set(code, box); // clean — the next pure call reuses it
    return v;
  }
  return {
    has: name => own.has(String(name)),
    pure: name => Boolean(own.get(String(name))?.pure),
    call(name, args = []) {
      if (!own.has(String(name))) throw fail(`no function ${name}`, 'script/no-function');
      try {
        if (own.get(String(name)).pure) return callPure(name, args);
        if (!interp) { interp = liveSandbox(code, api, memory, kept); globals = memory ? topVars(interp) : []; wake(interp, budget, globals, memory); }
        invoke(interp, name, args);
      } catch (e) { throw fail(`${name}: ${String(e?.message || e).replace(/^\w+: /, '')}`, e?.code || 'script/error'); }
      return result(interp, name);
    },
    close() { if (interp) sleep(interp, budget, globals, memory, kept); },
  };
}

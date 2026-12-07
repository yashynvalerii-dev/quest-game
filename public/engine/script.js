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
  onTimer: 'timer',        // a timer of the script rang (the «step» is the timer's name)
  onCommand: 'command',
  onActivityStart: 'activity-started', // Free Play 2б: an activity started (the «step» is the activity id)
  onActivityEnd: 'activity-ended',     // …ended: the handler gets «done» or «failed»
  onSignal: 'signal',      // П3: a signal of the scenario itself — signal(name, data); the handler gets the data
  onPing: 'pinged',        // a team ping arrived (the «step» is its kind: here / danger / found / help; the handler gets who)
  onDialogEnd: 'dialog-ended', // a talk with a character ended (the «step» is the character)
  onClose: 'popup-closed', // the player closed a message on the screen (the «step» is its name)    // K4: a button of a character / item — onCommand(obj, command, function (target) {…})    // the player answered ask(name, …): the «step» is the question's name, the handler gets the answer
});

/** Actions the API offers inside handlers (see makeApi in game.js). */
export const SCRIPT_ACTIONS = Object.freeze(['get', 'set', 'add', 'say', 'points', 'open', 'random', 'now',
  'give', 'take', 'place', 'has', 'whereIs', 'backpack', 'prop', 'setProp', 'itemTitle', 'ask', 'unask', 'inZone', 'timer', 'stopTimer', 'timeLeft',
  'show', 'hide', 'moveTo', 'isNear', 'enableCommand', 'disableCommand', 'popup', 'closePopup', 'spawn', 'destroy', 'templateOf', 'endGame',
  'startActivity', 'finishActivity', 'failActivity', 'activityState', 'activityPoints', 'activityTime',
  'showIndicator', 'hideIndicator', 'indicatorColor', 'indicatorMax',
  'enableZone', 'disableZone', 'showZone', 'hideZone', 'fogOn', 'fogOff', 'fogReveal', 'fogKnown',
  'setItemTitle', 'setItemIcon', 'setItemText', 'setItemHidden', 'itemIcon', 'itemText', 'countOf', 'takeOf', 'sound', 'talk', 'navigate', 'navOff', 'distanceTo', 'showMates', 'allowPings', 'itemsIn', 'itemsOf', 'propNames', 'zones', 'characters', 'log', 'signal', 'playerName', 'playerTeam']);

const PRELUDE = Object.entries(SCRIPT_EVENTS).map(([name, type]) => (name === 'onStart' || name === 'onFinish'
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
  + '\nvar __qgHandlers = [];\nfunction __qgOn(type, step, f) { __qgHandlers.push(f); __qgMeta(type, step === null ? null : String(step)); }\n';

function sandbox(code, init) {
  return new Interpreter(`${PRELUDE}\n${code}`, init);
}

function runLimited(interp, budget) {
  let steps = 0;
  while (interp.step()) { if (++steps > budget.left) throw Object.assign(new Error('too long'), {code: 'script/too-long'}); }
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
    runLimited(interp, {left: SCRIPT_LIMITS.steps});
    out = {ok: true, handlers};
  } catch (e) {
    out = {ok: false, handlers, error: {code: e.code || (e instanceof SyntaxError ? 'script/syntax' : 'script/error'), message: String(e.message || e).slice(0, 200),
      line: e.loc?.line}};
  }
  if (metaCache.size > 50) metaCache.clear();
  metaCache.set(code, out);
  return out;
}

/**
 * Run the handlers for these triggers ([{type, step}]) — e.g. after the engine's notes.
 * api: {get, set, add, say, points, open, random, now} — native functions acting on the game state.
 * onTriggers(cb): handlers may cause new triggers (open → opened); the engine feeds them back through `more()`.
 * → {runs, error?}
 */
export function runScript(code, api, triggers, {more = () => [], memory = null} = {}) {
  const meta = inspectScript(code);
  if (!meta.ok || !meta.handlers.length) return {runs: 0, error: meta.ok ? null : meta.error};
  const matches = t => meta.handlers.map((h, i) => ({h, i})).filter(({h}) => h.type === t.type && (h.step === null || [t.step, plain(t.step), t.alias].filter(x => x !== undefined).some(x => h.step === x
    || (h.step.endsWith('>') && String(x).startsWith(h.step))))); // onCommand(obj, f): every command of the object;
// a copy «kit#3» answers to the handlers of its template «kit» too
  const queue = [...triggers];
  if (!queue.some(t => matches(t).length)) return {runs: 0}; // nothing listens: no sandbox at all (most GPS ticks)
  const interp = sandbox(code, (it, global) => {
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
  const budget = {left: SCRIPT_LIMITS.steps};
  let runs = 0;
  const kept = {};
  const globals = memory ? topVars(interp) : [];
  try {
    runLimited(interp, budget); // the top level: registers the handlers again
    const saved = memory?.load() || {};
    const back = globals.filter(n => Object.hasOwn(saved, n));
    if (back.length) { interp.appendCode(back.map(n => `${n} = __qgLoad(${JSON.stringify(n)});`).join('\n')); runLimited(interp, budget); }
    while (queue.length) {
      const t = queue.shift();
      for (const {i} of matches(t)) {
        if (++runs > SCRIPT_LIMITS.runs) throw Object.assign(new Error('too many handler runs'), {code: 'script/too-many'});
        interp.appendCode(`__qgHandlers[${i}](${JSON.stringify(t.arg !== undefined ? t.arg : t.step)}${t.arg2 !== undefined ? `, ${JSON.stringify(t.arg2)}` : ''});`);
        runLimited(interp, budget);
        queue.push(...more());
      }
    }
    if (globals.length) {
      interp.appendCode(globals.map(n => `__qgSave(${JSON.stringify(n)}, typeof ${n} === 'function' ? null : ${n});`).join('\n'));
      runLimited(interp, budget);
      memory.save(remembered(kept));
    }
    return {runs};
  } catch (e) {
    return {runs, error: {code: e.code || 'script/error', message: String(e.message || e).slice(0, 200)}};
  }
}

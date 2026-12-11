// Hints of the scenario code editor (owner 2026-12-11, stage A): what CodeMirror offers while the scenarist types —
// the game API with the code of its block and its tooltip (public/editor/api-reference.js, generated from the blocks),
// and inside a string the ids of the quest's objects with their titles (as an IDE completes the members of an enum).
// Pure: no CodeMirror here, tests/code-assist.test.mjs.
import {API_REFERENCE} from './api-reference.js';

// «give(‹ITEM›)» → the call alone, with readable parameter names; «x === "‹STATE›"» → only the call
function callOf(code) {
  const c = String(code || '');
  const open = c.indexOf('(');
  if (open < 0) return c;
  let depth = 0;
  for (let i = open; i < c.length; i += 1) {
    if (c[i] === '(') depth += 1;
    else if (c[i] === ')' && --depth === 0) return c.slice(0, i + 1);
  }
  return c;
}
export const signatureOf = code => callOf(code).replace(/‹([A-Z_]+)›/g, (_, n) => n.toLowerCase());

/** A CodeMirror snippet template: ‹NAME› → a field to fill, «…» (a block's body) → the cursor stop inside. */
export function snippetOf(entry) {
  const sig = entry.kind === 'event' ? String(entry.code || `${entry.name}(function (step) { … });`) : callOf(entry.code) || `${entry.name}()`;
  const body = sig.replace(/\$\{/g, '$​{').replace(/‹([A-Z_]+)›/g, (_, n) => `\${${n.toLowerCase()}}`);
  return entry.kind === 'event' ? body.replace(/\{\s*…\s*\}/, '{\n\t${}\n}') : body;
}

/** The options for a name being typed: every function of the game API. */
export function apiOptions(ref = API_REFERENCE, tr = k => k) {
  return ref.map(e => ({
    label: e.name,
    type: e.kind === 'event' ? 'keyword' : 'function',
    detail: e.kind === 'event' ? tr('cm.kind.event') : e.kind === 'read' ? tr('cm.kind.read') : tr('cm.kind.action'),
    info: [signatureOf(e.code) || `${e.name}()`, e.tip || tr(`api.${e.name}`), e.ink ? tr('cm.ink') : ''].filter(Boolean).join('\n'),
    template: snippetOf(e),
    boost: e.kind === 'event' ? 1 : 0,
  }));
}

// What a parameter of the game API takes — from the name of the block's socket in its code (‹ZONE›, ‹ACT›…): context-
// aware completion (as IntelliSense offers only the members that fit a parameter's type). Free names (‹TIMER›, ‹TEXT›…)
// get no list.
const SOCKET_KINDS = {ZONE: ['zone'], ACT: ['activity'], STEP: ['task', 'finish'], CLS: ['class'], TPL: ['class'], ITEM: ['item', 'class'],
  VAR: ['var'], CHAR: ['character'], OBJ: ['character', 'class', 'item', 'zone'], IND: ['hud'], KIND: ['minigame'], CMD: ['cmd'], PROP: ['prop'],
  PLACE: ['task', 'zone'], WHERE: ['zone', 'task', 'where'], GOAL: ['task', 'zone', 'character', 'item']};
const PARAMS = new Map(API_REFERENCE.map(e => [e.name,
  splitArgs(callOf(e.code)).map(a => { const m = /‹([A-Z_]+)›/.exec(a); return m ? SOCKET_KINDS[m[1]] ?? null : null; })]));
function splitArgs(call) {
  const open = call.indexOf('(');
  if (open < 0) return [];
  const out = []; let depth = 0, cur = '';
  for (const ch of call.slice(open + 1, -1)) {
    if ('([{'.includes(ch)) depth += 1;
    if (')]}'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}
/** The kinds a parameter takes: paramKinds('onEnter', 0) → ['zone']; unknown → null (offer everything). */
export const paramKinds = (name, index) => PARAMS.get(name)?.[index] ?? null;
/** A known API parameter that is a free name or text (a timer, a message): no ids to offer. */
export const isFreeParam = (name, index) => PARAMS.has(name) && index < PARAMS.get(name).length && PARAMS.get(name)[index] === null;

/**
 * Which call and which argument the cursor is in: the text before the string being typed (without its quote) →
 * {name, index} or null. Strings, brackets and nested calls on the way are skipped.
 */
export function callContext(before) {
  let depth = 0, commas = 0;
  for (let i = before.length - 1; i >= 0; i -= 1) {
    const ch = before[i];
    if (ch === '"' || ch === "'") { // skip a string literal backwards
      let j = i - 1;
      while (j >= 0 && !(before[j] === ch && before[j - 1] !== '\\')) j -= 1;
      i = j;
      continue;
    }
    if (')]}'.includes(ch)) depth += 1;
    else if ('([{'.includes(ch)) {
      if (depth > 0) { depth -= 1; continue; }
      if (ch !== '(') return null;
      const m = /([A-Za-z_$][\w$]*)\s*$/.exec(before.slice(0, i));
      return m ? {name: m[1], index: commas} : null;
    } else if (ch === ',' && depth === 0) commas += 1;
    else if (ch === ';' && depth === 0) return null;
  }
  return null;
}

/** The options inside a string: ids of the quest's objects, each with its title and what it is. */
export function idOptions(quest, tr = k => k, kinds = null) {
  const q = quest || {};
  const out = [];
  const want = k => !kinds || kinds.includes(k);
  const add = (list, kind, title = x => x.title) => {
    if (!want(kind)) return;
    for (const x of list || []) if (x?.id) out.push({label: String(x.id), type: 'constant', detail: `${tr(`cm.id.${kind}`)}${title(x) ? ` · ${title(x)}` : ''}`});
  };
  add(q.zones, 'zone');
  add(q.characters, 'character');
  add((q.items || []).filter(i => !i.of), 'class');
  add((q.items || []).filter(i => i.of), 'item', i => i.title || q.items.find(c => c.id === i.of)?.title || i.of);
  add(q.activities, 'activity');
  add((q.nodes || []).filter(n => n.type === 'task'), 'task');
  add((q.nodes || []).filter(n => n.type === 'finish'), 'finish', n => n.text?.slice(0, 40));
  add(q.vars, 'var', v => v.kind);
  add(q.hud, 'hud');
  add(q.minigames, 'minigame');
  if (!kinds) for (const c of q.characters || []) for (const cmd of c.commands || []) out.push({label: `${c.id}>${cmd.id}`, type: 'constant', detail: `${tr('cm.id.command')} · ${c.title || c.id}: ${cmd.title || cmd.id}`});
  if (want('cmd') && kinds) { // the command of «enableCommand(obj, cmd)», «onCommand(obj, cmd, …)»: its own id
    const seen = new Set();
    for (const o of [...(q.characters || []), ...(q.items || []), ...(q.zones || [])]) for (const cmd of o.commands || []) {
      if (seen.has(cmd.id)) continue; seen.add(cmd.id);
      out.push({label: String(cmd.id), type: 'constant', detail: `${tr('cm.id.command')} · ${o.title || o.id}: ${cmd.title || cmd.id}`});
    }
  }
  if (want('prop') && kinds) {
    const names = new Set();
    for (const o of [...(q.characters || []), ...(q.zones || []), ...(q.items || []), ...(q.activities || [])]) for (const k of Object.keys(o.props || {})) names.add(k);
    for (const k of names) out.push({label: k, type: 'property', detail: tr('cm.id.prop')});
  }
  if (want('where') && kinds) out.push({label: 'player', type: 'constant', detail: tr('cm.id.player')});
  return out;
}

/**
 * Where the findings of the checks point in the code: a syntax error at its line; a finding about an object — at the
 * first quoted mention of its id. → [{from, to, severity, message}] for CodeMirror's linter.
 */
export function diagnosticsOf(code, {syntax = null, findings = []} = {}, lineRange = () => null) {
  const out = [];
  if (syntax && Number.isFinite(syntax.line)) {
    const r = lineRange(syntax.line);
    if (r) out.push({from: r.from, to: Math.max(r.to, r.from), severity: 'error', message: syntax.message});
  }
  for (const f of findings) {
    const ids = Object.values(f.params || {}).filter(v => typeof v === 'string' && /^[\w#.>-]{1,80}$/.test(v));
    let at = -1, len = 0;
    for (const id of ids) {
      for (const q of ['"', "'"]) {
        const i = code.indexOf(`${q}${id}${q}`);
        if (i >= 0 && (at < 0 || i < at)) { at = i; len = id.length + 2; }
      }
    }
    if (at >= 0) out.push({from: at, to: at + len, severity: f.level === 'error' ? 'error' : 'warning', message: f.text});
  }
  return out;
}

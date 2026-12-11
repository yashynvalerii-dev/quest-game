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

/** The options inside a string: ids of the quest's objects, each with its title and what it is. */
export function idOptions(quest, tr = k => k) {
  const q = quest || {};
  const out = [];
  const add = (list, kind, title = x => x.title) => {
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
  for (const c of q.characters || []) for (const cmd of c.commands || []) out.push({label: `${c.id}>${cmd.id}`, type: 'constant', detail: `${tr('cm.id.command')} · ${c.title || c.id}: ${cmd.title || cmd.id}`});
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

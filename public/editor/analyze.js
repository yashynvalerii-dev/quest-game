// «Сборка» of a scenario (owner «да» 2026-11-29): does the script start, is the quest well-formed, and does it make
// sense as a game — actions that cannot work or mean nothing («бессмысленные действия»). Pure: reads the generated
// JavaScript with the sandbox's own parser (acorn) and the quest. Plus the robot player (public/engine/robot.js).
// Texts: public/locales/ru.js 'an.*'. Tests: tests/analyze.test.mjs.
import {MINIGAMES, presetOf} from '../engine/minigames.js';
import '../vendor/js-interpreter.js'; // puts the acorn parser on globalThis
import {SOUNDS} from '../engine/sounds.js';
import {BASEMAPS, allowedBasemaps} from '../map/basemaps.js';
import {inspectScript, scriptFunctions, SCRIPT_EVENTS} from '../engine/script.js';
import {validateQuest, upgraded} from '../quest/format.js';
import {explore} from '../engine/robot.js';
import {newGame, apply} from '../engine/game.js';

const EVENTS = Object.keys(SCRIPT_EVENTS);
/** id → «значок Название (id)» for every named object of a quest. */
export function objectLabels(quest) {
  const items = quest?.items || [];
  const m = new Map();
  for (const it of items) { const c = it.of ? items.find(x => x.id === it.of) || {} : it; m.set(it.id, `${it.icon || c.icon || '📦'} ${it.title || c.title || it.id} (${it.id})`); }
  for (const z of quest?.zones || []) m.set(z.id, `◎ ${z.title || z.id} (${z.id})`);
  for (const c of quest?.characters || []) m.set(c.id, `${c.icon || '🧑'} ${c.title || c.id} (${c.id})`);
  for (const a of quest?.activities || []) m.set(a.id, `🏁 ${a.title || a.id} (${a.id})`);
  for (const n of quest?.nodes || []) if (n.title) m.set(n.id, `📍 ${n.title} (${n.id})`);
  for (const x of quest?.hud || []) m.set(x.id, `${x.icon ? `${x.icon} ` : ''}${x.title || x.id} (${x.id})`);
  return m;
}
const checksOf = node => (Array.isArray(node?.checks?.list) ? node.checks.list : []);

function walk(node, fn, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  fn(node, parent);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach(x => x && typeof x.type === 'string' && walk(x, fn, node));
    else if (v && typeof v.type === 'string') walk(v, fn, node);
  }
}
const lit = n => (n?.type === 'Literal' ? n.value : undefined);
const callName = n => (n?.type === 'CallExpression' && n.callee.type === 'Identifier' ? n.callee.name : null);

/**
 * «Засчитать задание» under «получил / больше нет предмета» (D-040): such an event repeats — a thing found before the
 * task, several things at once — so the call must be guarded by «задание открыто» of THE SAME task on its path.
 * Flow-sensitive, as TypeScript's narrowing / Kotlin's smart casts: a guard holds inside «if (taskOpen(T))», after
 * «if (!taskOpen(T)) return;», on the right of «taskOpen(T) && …»; and it follows the calls into the scenario's own
 * functions, their parameters replaced by the caller's arguments (an interprocedural walk over the call graph).
 * → [{item, step}] — every unguarded call, once.
 */
export function unguardedCompletes(ast, code) {
  const fns = new Map();
  walk(ast, n => {
    if (n.type === 'FunctionDeclaration' && n.id) fns.set(n.id.name, n);
    if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.init?.type === 'FunctionExpression') fns.set(n.id.name, n.init);
  });
  const text = (n, subst) => {
    if (!n) return '';
    if (n.type === 'Identifier' && subst.has(n.name)) return subst.get(n.name);
    if (n.type === 'Literal') return JSON.stringify(n.value);
    return code.slice(n.start, n.end).replace(/\s+/g, '');
  };
  const isTrue = n => n?.type === 'Literal' && n.value === true;
  const isFalse = n => n?.type === 'Literal' && n.value === false;
  // tasks surely open when the test is true / when it is false
  const yes = (t, subst) => {
    if (!t) return [];
    if (callName(t) === 'taskOpen') return [text(t.arguments[0], subst)];
    if (t.type === 'LogicalExpression' && t.operator === '&&') return [...yes(t.left, subst), ...yes(t.right, subst)];
    if (t.type === 'UnaryExpression' && t.operator === '!') return no(t.argument, subst);
    if (t.type === 'BinaryExpression' && ['==', '==='].includes(t.operator)) return isTrue(t.right) ? yes(t.left, subst) : isFalse(t.right) ? no(t.left, subst) : [];
    if (t.type === 'BinaryExpression' && ['!=', '!=='].includes(t.operator)) return isFalse(t.right) ? yes(t.left, subst) : isTrue(t.right) ? no(t.left, subst) : [];
    return [];
  };
  const no = (t, subst) => {
    if (!t) return [];
    if (t.type === 'LogicalExpression' && t.operator === '||') return [...no(t.left, subst), ...no(t.right, subst)];
    if (t.type === 'UnaryExpression' && t.operator === '!') return yes(t.argument, subst);
    if (t.type === 'BinaryExpression') return yes({...t, operator: {'==': '!=', '===': '!==', '!=': '==', '!==': '==='}[t.operator] ?? '?'}, subst);
    return [];
  };
  const exits = s => !!s && (s.type === 'ReturnStatement' || s.type === 'ThrowStatement'
    || (s.type === 'ExpressionStatement' && callName(s.expression) === 'error')
    || (s.type === 'BlockStatement' && exits(s.body.at(-1))));
  const out = new Map();
  const visit = (n, guards, cx) => {
    if (!n || typeof n.type !== 'string') return;
    const plus = list => new Set([...guards, ...list]);
    switch (n.type) {
      case 'FunctionExpression': case 'FunctionDeclaration': return; // another body: a callback, a declaration
      case 'BlockStatement': case 'Program': {
        let g = guards;
        for (const s of n.body) {
          visit(s, g, cx);
          if (s.type === 'IfStatement' && !s.alternate && exits(s.consequent)) g = new Set([...g, ...no(s.test, cx.subst)]);
        }
        return;
      }
      case 'IfStatement': case 'ConditionalExpression':
        visit(n.test, guards, cx);
        visit(n.consequent, plus(yes(n.test, cx.subst)), cx);
        visit(n.alternate, plus(no(n.test, cx.subst)), cx);
        return;
      case 'LogicalExpression':
        visit(n.left, guards, cx);
        visit(n.right, plus(n.operator === '&&' ? yes(n.left, cx.subst) : no(n.left, cx.subst)), cx);
        return;
      case 'CallExpression': {
        for (const a of n.arguments) visit(a, guards, cx);
        const name = callName(n);
        if (name === 'completeTask') {
          const step = text(n.arguments[0], cx.subst);
          if (!guards.has(step)) out.set(`${cx.item}|${step}`, {item: cx.item, step: n.arguments[0]?.type === 'Literal' || /^".*"$/.test(step) ? JSON.parse(step) : step});
        } else if (name && fns.has(name) && !cx.stack.includes(name) && cx.stack.length < 8) {
          const f = fns.get(name);
          const subst = new Map(f.params.map((p, i) => [p.name, n.arguments[i] ? text(n.arguments[i], cx.subst) : 'undefined']));
          visit(f.body, guards, {...cx, subst, stack: [...cx.stack, name]});
        }
        return;
      }
      default:
        for (const key of Object.keys(n)) {
          if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
          const v = n[key];
          if (Array.isArray(v)) v.forEach(x => visit(x, guards, cx));
          else if (v && typeof v.type === 'string') visit(v, guards, cx);
        }
    }
  };
  walk(ast, n => {
    const name = callName(n);
    if (name !== 'onGet' && name !== 'onLose') return;
    const h = n.arguments.at(-1);
    if (h?.type !== 'FunctionExpression') return;
    const item = lit(n.arguments[0]);
    visit(h.body, new Set(), {subst: new Map(), stack: [], item: typeof item === 'string' ? item : '*'});
  });
  return [...out.values()];
}

/** Logic findings of the script: [{level, kind: 'logic'|'build', code, params}] */
export function logicFindings(quest, code) {
  const out = [];
  // a known id in a message reads «⚙️ Шестерёнка (class1)» — the name first, the id in brackets (owner 2026-12-07)
  const names = objectLabels(quest);
  const add = (level, codeKey, params = {}) => out.push({level, kind: 'logic', code: codeKey,
    params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'string' && names.has(v) ? names.get(v) : v]))});
  let ast;
  try { ast = globalThis.acorn.parse(code, {ecmaVersion: 5}); } catch { return out; } // syntax — reported by the build
  const nodes = new Map((quest.nodes || []).map(n => [n.id, n]));
  const declared = new Set((quest.vars || []).map(v => v.id));
  const usedInQuest = new Set(JSON.stringify(quest.edges || []).match(/"(?:var|flag|counter)":"([^"]+)"/g)?.map(s => s.split(':"')[1].slice(0, -1)) || []);
  const sets = new Map(), gets = new Set();
  const items = new Map((quest.items || []).map(i => [i.id, i]));
  const propsSet = new Set();
  const handlers = [];
  const asked = new Set(), answered = new Set();
  let askedAny = false, answeredAny = false;
  const zones = new Set((quest.zones || []).map(z => z.id));
  const chars = new Set((quest.characters || []).map(c => c.id));
  const acts = new Set((quest.activities || []).map(a => a.id));
  const hud = new Set((quest.hud || []).map(x => x.id));
  // items: a class carries the commands; its instances answer them too (item classes, 2026-12-06)
  const classOf = new Map((quest.items || []).filter(i => !i.of).map(i => [i.id, i]));
  const objects = new Map([...(quest.items || []).map(i => i.of ? [i.id, {...i, commands: classOf.get(i.of)?.commands}] : [i.id, i]),
    ...(quest.characters || []).map(c => [c.id, c]), ...(quest.zones || []).map(z => [z.id, z])]);
  const heard = new Set();
  let heardAny = false;
  const sent = new Set(), listened = new Set(); let sentAny = false, listenedAny = false; // П3 signals
  const timers = new Set(), rung = new Set();
  const popups = new Set(), closes = new Set();
  let popupsAny = false;
  let timersAny = false, rungAny = false;
  walk(ast, n => {
    const name = callName(n);
    if (!name) {
      // a condition that is always the same
      if ((n.type === 'IfStatement' || n.type === 'WhileStatement' || n.type === 'ConditionalExpression') && n.test) {
        const t = n.test;
        if (t.type === 'Literal' && n.type !== 'WhileStatement') add('warning', 'an.const-condition', {value: String(t.value)});
        if (t.type === 'BinaryExpression' && t.left.type === 'Literal' && t.right.type === 'Literal') add('warning', 'an.const-condition', {value: `${t.left.raw} ${t.operator} ${t.right.raw}`});
        if (t.type === 'BinaryExpression' && callName(t.left) === 'random' && t.right.type === 'Literal') {
          const v = Number(t.right.value);
          if ((['<', '<='].includes(t.operator) && v <= 0) || (['>', '>='].includes(t.operator) && v >= 1)) add('warning', 'an.random-never', {op: t.operator, value: v});
          if ((['<'].includes(t.operator) && v > 1) || (['>', '>='].includes(t.operator) && v < 0)) add('warning', 'an.random-always', {op: t.operator, value: v});
        }
      }
      if (n.type === 'WhileStatement' && n.test.type === 'Literal' && n.test.value) {
        let hasBreak = false;
        walk(n.body, x => { if (x.type === 'BreakStatement' || x.type === 'ReturnStatement') hasBreak = true; });
        if (!hasBreak) add('error', 'an.endless-loop');
      }
      return;
    }
    const a0 = lit(n.arguments[0]);
    if (name === 'sound' && typeof a0 === 'string' && !SOUNDS.includes(a0)) add('error', 'an.no-sound', {name: a0});
    if (['spawn', 'countOf', 'takeOf', 'itemsOf'].includes(name) && typeof a0 === 'string' && !(items.get(a0) && !items.get(a0).of)) add('error', 'an.no-class', {item: a0});
    const ITEM_CALLS = ['give', 'take', 'place', 'has', 'whereIs', 'prop', 'setProp', 'itemTitle', 'setItemTitle', 'setItemIcon', 'setItemText', 'setItemHidden', 'itemIcon', 'itemText', 'onGet', 'onLose', 'onHand', 'inHand'];
    // П2: properties belong to zones, characters and activities too
    const other = ['prop', 'setProp', 'propNames'].includes(name) && typeof a0 === 'string' && !items.has(a0)
      ? [...(quest.zones || []), ...(quest.characters || []), ...(quest.activities || [])].find(o => o.id === a0) : null;
    if (other) {
      const pn = lit(n.arguments[1]);
      if (name === 'prop' && typeof pn === 'string' && !(pn in (other.props || {})) && !propsSet.has(`${a0}.${pn}`)) add('warning', 'an.no-prop', {item: a0, prop: pn});
      if (name === 'setProp' && typeof pn === 'string') propsSet.add(`${a0}.${pn}`);
    } else if (ITEM_CALLS.includes(name) && typeof a0 === 'string') {
      const item = items.get(a0);
      if (!item) add('error', 'an.no-item', {item: a0});
      // a class is a kind of thing, not a thing: it lies nowhere; «когда получил / потерял» may still listen to a whole class
      else if (!item.of && !['onGet', 'onLose', 'onHand', 'inHand'].includes(name)) add('error', 'an.class-as-thing', {item: a0}); // D-079: in hand — a thing or its class
      const pn = lit(n.arguments[1]);
      const allProps = {...(items.get(item?.of)?.props || {}), ...(item?.props || {})};
      if (item && (name === 'prop') && typeof pn === 'string' && !(pn in allProps) && !propsSet.has(`${a0}.${pn}`)) add('warning', 'an.no-prop', {item: a0, prop: pn});
      if (name === 'setProp' && typeof pn === 'string') propsSet.add(`${a0}.${pn}`);
      if (name === 'place' && typeof pn === 'string' && !nodes.has(pn) && !zones.has(pn)) add('error', 'an.open-no-step', {step: pn});
      if (name === 'onGet' || name === 'onLose' || name === 'onHand') { handlers.push(`${name}|${a0}|${code.slice(n.arguments[1]?.start ?? 0, n.arguments[1]?.end ?? 0)}`); return; }
    }
    if (name === 'onAnswer') {
      if (typeof a0 === 'string') answered.add(a0); else answeredAny = true;
      handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`);
      return;
    }
    if (['onEnter', 'onExit', 'onItemEnter', 'onItemExit', 'inZone', 'enableZone', 'disableZone', 'showZone', 'hideZone'].includes(name)) {
      if (typeof a0 === 'string' && !zones.has(a0)) add('error', 'an.no-zone', {zone: a0});
      // only the events are handlers; enableZone / hideZone… are actions — called twice is fine (QA 14.12: a false «duplicate»)
      if (name.startsWith('on')) { handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`); return; }
    }
    // Free Play 2б: activities by id
    if (['startActivity', 'finishActivity', 'failActivity', 'activityState', 'activityPoints', 'activityTime', 'onActivityStart', 'onActivityEnd'].includes(name)) {
      if (typeof a0 === 'string' && !acts.has(a0)) add('error', 'an.no-activity', {id: a0});
      if (name.startsWith('on')) { handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`); return; }
    }
    if (['showIndicator', 'hideIndicator', 'indicatorColor', 'indicatorMax'].includes(name) && typeof a0 === 'string' && !hud.has(a0)) add('error', 'an.no-indicator', {id: a0});
    if (['navigate', 'distanceTo'].includes(name) && typeof a0 === 'string' && !zones.has(a0) && !(quest.nodes || []).some(x => x.id === a0 && x.place)
      && !(quest.characters || []).some(c => c.id === a0) && !(quest.items || []).some(i => i.of && i.id === a0)) add('error', 'an.no-place', {id: a0});
    if (['fogReveal', 'fogKnown'].includes(name) && typeof a0 === 'string' && a0 !== 'player'
      && !zones.has(a0) && !(quest.nodes || []).some(x => x.id === a0) && !(quest.characters || []).some(c => c.id === a0)) add('error', 'an.no-place', {id: a0});
    if (name === 'onCommand') {
      const cmd = lit(n.arguments[1]);
      if (typeof a0 === 'string') {
        const o = objects.get(a0);
        if (!o) add('error', 'an.no-object', {obj: a0});
        else if (typeof cmd === 'string' && cmd !== 'take' && !o.commands?.some(c => c.id === cmd)) add('error', 'an.no-command', {obj: a0, command: cmd});
        if (typeof cmd === 'string') heard.add(`${a0}>${cmd}`); else heard.add(`${a0}>*`);
      } else heardAny = true;
      handlers.push(`${name}|${typeof a0 === 'string' ? `${a0}>${cmd ?? '*'}` : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`);
      // field 15.12: «if (… !inHand(x) …) return;» — the button stays bright and silently does nothing without the
      // thing in hand; the zone's state table rule «нужно в руке» greys it with a reason instead (D-079)
      const fn = n.arguments.at(-1);
      const zoneRule = typeof a0 === 'string' && typeof cmd === 'string'
        && Object.values((quest.zones || []).find(z => z.id === a0)?.states || {}).some(s => s?.cmds?.[cmd]?.hand);
      if (!zoneRule && fn?.type === 'FunctionExpression' && typeof cmd === 'string') {
        const silent = fn.body.body.some(s => {
          if (s.type !== 'IfStatement') return false;
          const then = s.consequent.type === 'BlockStatement' && s.consequent.body.length === 1 ? s.consequent.body[0] : s.consequent;
          if (then.type !== 'ReturnStatement') return false;
          let neg = false;
          walk(s.test, x => { if (x.type === 'UnaryExpression' && x.operator === '!' && callName(x.argument) === 'inHand') neg = true; });
          return neg;
        });
        if (silent) add('warning', 'an.silent-hand', {obj: typeof a0 === 'string' ? a0 : '…', command: cmd});
      }
      return;
    }
    if (['show', 'hide', 'moveTo', 'talk'].includes(name) && typeof a0 === 'string' && !chars.has(a0)) add('error', 'an.no-character', {char: a0});
    // D-055: the invitation of a zone or a character
    if (['enableInvite', 'disableInvite'].includes(name) && typeof a0 === 'string' && !zones.has(a0) && !chars.has(a0)) add('error', 'an.no-invite', {id: a0});
    // D-065: the base maps a scenario allows must meet the quest's own list; the map buttons are known
    if (name === 'mapBasemaps' && n.arguments[0]?.type === 'ArrayExpression') {
      const ids = n.arguments[0].elements.map(e => (e?.type === 'Literal' ? String(e.value) : null)).filter(x => x !== null);
      const bad = ids.filter(id => !BASEMAPS.includes(id));
      if (bad.length) add('error', 'an.basemap-unknown', {ids: bad.join(', '), all: BASEMAPS.join(', ')});
      else if (ids.length === n.arguments[0].elements.length && !ids.some(id => allowedBasemaps(quest).allowed.includes(id))) add('error', 'an.basemap-none', {ids: ids.join(', '), allowed: allowedBasemaps(quest).allowed.join(', ')});
    }
    if (['mapButtonOff', 'mapButtonOn'].includes(name) && typeof a0 === 'string' && !['me', 'fit', 'zoom', 'scale', 'edge'].includes(a0)) add('error', 'an.map-button', {id: a0});
    if (name === 'talk' && typeof a0 === 'string' && chars.has(a0) && !(quest.characters || []).find(c => c.id === a0)?.dialog?.trim()) add('error', 'an.no-dialog', {char: a0});
    if (name === 'moveTo' && typeof lit(n.arguments[1]) === 'string' && !nodes.has(lit(n.arguments[1])) && !zones.has(lit(n.arguments[1]))) add('error', 'an.open-no-step', {step: lit(n.arguments[1])});
    if (name === 'isNear' && typeof a0 === 'string' && !objects.has(a0)) add('error', 'an.no-object', {obj: a0});
    if ((name === 'enableCommand' || name === 'disableCommand' || name === 'setCommand') && typeof a0 === 'string') {
      const o = objects.get(a0); const cmd = lit(n.arguments[1]);
      if (!o) add('error', 'an.no-object', {obj: a0});
      else if (typeof cmd === 'string' && cmd !== 'take' && !o.commands?.some(c => c.id === cmd)) add('error', 'an.no-command', {obj: a0, command: cmd});
    }
    if (name === 'onTimer') {
      if (typeof a0 === 'string') rung.add(a0); else rungAny = true;
      handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`);
      return;
    }
    if (name === 'timer') {
      if (typeof a0 === 'string') timers.add(a0); else timersAny = true;
      const sec = lit(n.arguments[1]);
      if (typeof sec === 'number' && sec <= 0) add('warning', 'an.timer-zero', {timer: a0 ?? '?'});
    }
    if (name === 'popup') { if (typeof a0 === 'string') popups.add(a0); else popupsAny = true; }
    if (name === 'onClose') {
      if (typeof a0 === 'string') closes.add(a0);
      handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`);
      return;
    }
    if (name === 'ask') {
      if (typeof a0 === 'string') asked.add(a0); else askedAny = true;
      const opts = n.arguments[2];
      if (opts?.type === 'ArrayExpression' && !opts.elements.length) add('warning', 'an.ask-empty', {ask: a0 ?? '?'});
    }
    // signals and pings: their first word is a name / a kind, not a step
    if (name === 'signal') { if (typeof a0 === 'string') sent.add(a0); else sentAny = true; }
    // «только чтение» (D-035): the named function must be the scenario's own
    if (name === 'pure' && typeof a0 === 'string' && !scriptFunctions(code).some(f => f.name === a0)) add('error', 'an.pure-no-function', {fn: a0});
    // mini-games: the first word is the mini-game's name; its kind must exist
    if (name === 'minigame' && typeof lit(n.arguments[1]) === 'string' && !MINIGAMES[lit(n.arguments[1])] && !presetOf(quest, lit(n.arguments[1]))) add('error', 'an.no-minigame', {kind: lit(n.arguments[1])});
    if (name === 'onMinigameEnd') { handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`); return; }
    if (name === 'onSignal' || name === 'onPing') {
      if (name === 'onSignal') { if (typeof a0 === 'string') listened.add(a0); else listenedAny = true; }
      handlers.push(`${name}|${typeof a0 === 'string' ? a0 : '*'}|${code.slice(n.arguments.at(-1)?.start ?? 0, n.arguments.at(-1)?.end ?? 0)}`);
      return;
    }
    if (EVENTS.includes(name) && typeof a0 === 'string') {
      const step = nodes.get(a0);
      handlers.push(`${name}|${a0}|${code.slice(n.arguments[1]?.start ?? 0, n.arguments[1]?.end ?? 0)}`);
      if (!step) { add('error', 'an.no-step', {event: name, step: a0}); return; }
      if ((name === 'onArrive' || name === 'onLeave') && !Number.isFinite(step.place?.lat)) add('warning', 'an.arrive-no-place', {event: name, step: a0});
      if (name === 'onWrong' && !checksOf(step).some(c => c.kind !== 'gps')) add('warning', 'an.wrong-no-question', {step: a0});
      if (name === 'onDone' && step.type !== 'task') add('warning', 'an.done-not-task', {step: a0, type: step.type});
    } else if (EVENTS.includes(name)) {
      handlers.push(`${name}|*|${code.slice(n.arguments[0]?.start ?? 0, n.arguments[0]?.end ?? 0)}`);
    }
    if (name === 'open' && typeof a0 === 'string' && !nodes.has(a0)) add('error', 'an.open-no-step', {step: a0});
    // «засчитать задание» (D-037): a task of the quest that has the «по сценарию» check
    if (name === 'completeTask' && typeof a0 === 'string') {
      const node = (quest.nodes || []).find(x => x.id === a0);
      if (!node || node.type !== 'task') add('error', 'an.complete-no-task', {step: a0});
      else if (!(node.checks?.list || []).some(c => c.kind === 'script')) add('error', 'an.complete-no-check', {step: a0});
    }
    if (name === 'setProgress' && typeof a0 === 'string' && (quest.nodes || []).find(x => x.id === a0)?.type !== 'task') add('error', 'an.task-open-no-task', {step: a0});
    if (name === 'taskOpen' && typeof a0 === 'string' && (quest.nodes || []).find(x => x.id === a0)?.type !== 'task') add('error', 'an.task-open-no-task', {step: a0});
    if (name === 'say' && (a0 === '' || (n.arguments.length === 0))) add('warning', 'an.say-empty');
    if (name === 'points' && n.arguments.length > 1) { const act = lit(n.arguments[1]); if (typeof act === 'string' && !acts.has(act)) add('error', 'an.no-activity', {id: act}); }
    if (name === 'points' && n.arguments.length < 2 && (quest.settings?.scoring ?? 'none') === 'none' && !(quest.activities || []).some(a => a.scoring && a.scoring !== 'none')) add('warning', 'an.points-off');
    if ((name === 'set' || name === 'add') && typeof a0 === 'string') sets.set(a0, (sets.get(a0) || 0) + 1);
    if (name === 'get' && typeof a0 === 'string') gets.add(a0);
  });
  for (const u of unguardedCompletes(ast, code)) add('warning', 'an.complete-unguarded', u);
  for (const v of sets.keys()) if (!gets.has(v) && !usedInQuest.has(v)) add('warning', 'an.var-never-read', {name: v});
  for (const v of gets) if (!sets.has(v) && !declared.has(v)) add('error', 'an.var-never-set', {name: v});
  // a button nobody listens to does nothing when pressed
  if (!heardAny) for (const o of objects.values()) {
    if (o.of) continue; // an instance shares its class's buttons
    const who = [o.id, ...(quest.items || []).filter(i => i.of === o.id).map(i => i.id)];
    for (const c of o.commands || []) {
      if (c.id === 'talk' && o.dialog?.trim()) continue; // the Ink dialogue answers «Поговорить» itself
      if (!who.some(w => heard.has(`${w}>${c.id}`) || heard.has(`${w}>*`))) add('warning', 'an.command-no-handler', {obj: o.id, command: c.id});
    }
  }
  if (!listenedAny) for (const a of sent) if (!listened.has(a)) add('warning', 'an.signal-unheard', {name: a});
  if (!sentAny) for (const a of listened) if (!sent.has(a)) add('warning', 'an.signal-never-sent', {name: a});
  if (!popupsAny) for (const a of closes) if (!popups.has(a)) add('warning', 'an.close-never-shown', {name: a});
  if (!timersAny) for (const a of rung) if (!timers.has(a)) add('warning', 'an.timer-never-set', {timer: a});
  if (!rungAny) for (const a of timers) if (!rung.has(a)) add('warning', 'an.timer-no-handler', {timer: a});
  if (!askedAny) for (const a of answered) if (!asked.has(a)) add('warning', 'an.answer-never-asked', {ask: a});
  if (!answeredAny) for (const a of asked) if (!answered.has(a)) add('warning', 'an.ask-no-handler', {ask: a});
  const dup = handlers.filter((h, i) => handlers.indexOf(h) !== i);
  for (const d of new Set(dup)) add('warning', 'an.duplicate-handler', {event: d.split('|')[0], step: d.split('|')[1]});
  return out;
}

/**
 * The whole build: → {ok (no errors), findings: [{level, kind, code, params}], robot, at}
 * extra — findings from the editor itself (blocks outside events, empty dropdowns).
 */
export function buildReport(quest, code, {extra = [], robot = true, logic = true, run: given = null, stopped = null} = {}) {
  const findings = [...extra];
  const ins = inspectScript(code);
  if (!ins.ok) findings.push({level: 'error', kind: 'build', code: 'an.script', params: {message: ins.error.message, line: ins.error.line ?? ''}});
  const q = {...upgraded(quest), script: {code}}; // a quest of the one-line days: one activity «main»
  for (const i of validateQuest(q).issues) {
    if (i.code === 'settings.contact-missing' || i.code === 'participants.none') continue; // switching on, not playing
    findings.push({level: i.level, kind: 'build', code: `issue.${i.code}`, params: {...(i.params || {}), node: i.node ?? ''}});
  }
  if (ins.ok && logic) findings.push(...logicFindings(q, code));
  // robot «off» (Free Play, owner 2026-12-05): integrity only — errors stay, logic warnings go
  if (!logic) for (let i = findings.length - 1; i >= 0; i--) if (findings[i].level !== 'error') findings.splice(i, 1);
  // a trial start, even with the robot off (scenarist's letter 2026-12-17: a big world imported clean, then its start
  // failed on the phone with an empty screen) — the same «smoke test» every build gets before it ships
  if (ins.ok && !findings.some(f => f.level === 'error' && f.kind === 'build')) {
    try {
      const r = apply(q, newGame(q, 'check'), {type: 'start', at: Date.UTC(2026, 0, 3, 10, 0)});
      for (const n of r.notes) if (n.type === 'script-error') findings.push({level: 'error', kind: 'run', code: 'an.start-error', params: {message: n.message}});
    } catch (e) { findings.push({level: 'error', kind: 'run', code: 'an.start-error', params: {message: String(e?.message || e).slice(0, 200)}}); }
  }
  let run = null;
  // a stopped check is not a passed one (scenario department 2026-12-07): it stays a warning on the report
  if (stopped) findings.push({level: 'warning', kind: 'run', code: 'an.robot-stopped', params: {states: stopped.states ?? 0}});
  if (robot && ins.ok && !stopped && !findings.some(f => f.level === 'error' && f.kind === 'build')) {
    run = given || explore(q);
    const atStart = new Set(findings.filter(f => f.code === 'an.start-error').map(f => f.params.message));
    for (const e of run.scriptErrors) if (!atStart.has(e.message)) findings.push({level: 'error', kind: 'run', code: 'an.run-error', params: {message: e.message, path: e.path.join(' → ')}});
    for (const s of run.stuck) findings.push({level: 'error', kind: 'run', code: 'an.stuck', params: {path: s.path.join(' → ')}});
    for (const f of run.finishes.never) findings.push({level: 'warning', kind: 'run', code: 'an.finish-never', params: {step: f}});
    for (const id of run.activities?.never || []) findings.push({level: 'warning', kind: 'run', code: 'an.activity-never', params: {id, title: (q.activities || []).find(x => x.id === id)?.title || id}});
    for (const s of run.steps.never) findings.push({level: 'warning', kind: 'run', code: 'an.step-never', params: {step: s}});
    for (const r of run.refused) findings.push({level: 'warning', kind: 'run', code: 'an.refused', params: {reason: r.reason, step: r.node ?? '', path: r.path.join(' → ')}});
    if (run.limit) findings.push({level: 'warning', kind: 'run', code: 'an.limit', params: {states: run.states}});
  }
  return {ok: !findings.some(f => f.level === 'error') && !stopped, findings, robot: run, stopped: Boolean(stopped), at: new Date().toISOString()};
}

/** The report as Markdown — for the scenarist (copy button now; GitHub Issues later). t: the i18n function. */
export function reportMarkdown(report, {quest, code, version, t}) {
  const errors = report.findings.filter(f => f.level === 'error').length;
  const warnings = report.findings.length - errors;
  const lines = [`## ${t('an.title')}: ${quest.title || quest.id} (${quest.id})`, '',
    `${report.at} · ${version} · ${t('an.summary', {errors, warnings})}`];
  if (report.robot) {
    const total = report.robot.finishes.reached.length + report.robot.finishes.never.length;
    lines.push(t('an.robot', {states: report.robot.states, reached: report.robot.finishes.reached.length, total}));
  }
  for (const kind of ['build', 'run', 'logic']) {
    const list = report.findings.filter(f => f.kind === kind);
    if (!list.length) continue;
    lines.push('', `### ${t(`an.kind.${kind}`)}`);
    for (const f of list) lines.push(`- ${f.level === 'error' ? '❌' : '⚠️'} ${t(f.code, f.params)}`);
  }
  lines.push('', '```js', code || '', '```');
  return lines.join('\n');
}

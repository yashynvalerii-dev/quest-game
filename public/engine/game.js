// Game engine — one player's progress through a format v2 quest (docs/SCENARIO_FORMAT_V2.md).
// A pure reducer: apply(quest, state, event) → {state, notes}. The state is plain JSON, so it is saved to the
// phone after every step and survives reloads; the same engine runs in the lab, on players' phones and for checks.
// Time is always the event's `at` (game time from the game clock), never Date.now() inside the engine.
//
// Events: start · gps · confirm · submit · choose · tick · organizer.
// Notes (for the screen): opened · arrived · left · checked · wrong · completed · failed · message · finished ·
// waiting · refused.
import {arrivalStep, zoneDistance, zoneRadius} from './arrival.js';
import {MATES_MODES, PING_KINDS} from '../party/team.js';
import {NAV_MODES, NAV_MARKERS, TREND_M, navLevel, goalDistance, bearingDeg, centreOf, areaMarker, sectorCover, sectorDistance, sectorWords, SECTOR_MARGIN_M} from './nav.js';
import {TALK, openDialog, DIALOG_API} from './dialog.js';
import {MINIGAMES, MINIGAME_LIMITS, cleanParams, presetOf, leaveRule, lookOverride} from './minigames.js';
import {BASEMAPS, allowedBasemaps} from '../map/basemaps.js';
import {HINT_TABS, HINT_STYLES, hintStyle} from '../player/hints.js';
import {SOUNDS} from './sounds.js';
import {evaluate} from './conditions.js';
import {calc} from './logic.js';
import {runScript, scriptSession, scriptFunctions, SCRIPT_EVENTS} from './script.js';
import {settingsOf, normalizeAnswer, nodeOf, edgesFrom, distanceM} from './v2.js';
import {LIMITS, upgraded} from '../quest/format.js';
import {hudView} from './hud.js';
import {newFog, fogVisit, fogReveal, fogRankAt} from './fog.js';

/** D-077: the answer the scenario hears when the player walked away from the place of a question. */
export const ASK_LEFT = 'left';
export const STATE_VERSION = 1;

// The random stream (D-053, as Unreal's RandomStream / Godot's RandomNumberGenerator): «player» — the seed comes from
// the quest and the player (every playthrough of that player draws the same); «run» — the caller gives a playthrough
// {id, seed} (a new one on «Начать заново», drawn with crypto.getRandomValues: player/run.js) and the seed is saved
// in the game, so a resumed game keeps its draws. Without a run (robot, previews) — the player's seed, reproducible.
export function newGame(quest, player = 'p1', profile = null, run = null) {
  const perRun = quest.settings?.random === 'run' && run && Number.isInteger(run.seed);
  return {
    ...(perRun ? {run: String(run.id || '').slice(0, 24)} : {}),
    v: STATE_VERSION, questId: quest.id, player, ...(profile ? {me: cleanProfile(profile)} : {}), startedAt: null, finished: null,
    active: {}, done: {}, waiting: {}, closed: [], vars: initialVars(quest), points: 0,
    pos: null, diary: [], seq: 0, lastAt: null, seed: perRun ? run.seed >>> 0 : seedOf(`${quest.id}|${player}`), rand: 0, items: initialItems(quest), asks: {}, zones: {}, timers: {}, chars: {}, cmds: {}, popups: [], acts: {}, hud: {}, fog: newFog(quest.settings?.fog === 'on'),
  };
}

// the player's profile (owner 2026-12-07): the name typed at the entrance and the team — for «Привет, {playerName()}!»
function cleanProfile(p) {
  return {name: String(p?.name ?? '').trim().slice(0, 24), ...(/^[A-D]$/.test(String(p?.team ?? '')) ? {team: String(p.team)} : {})};
}

// random() of a script: repeatable for the same game (the lab and the cloud replay the same events → the same luck).
function seedOf(text) { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function seededRandom(st) {
  st.seed ??= 1; st.rand = (st.rand ?? 0) + 1;
  let t = (st.seed + Math.imul(st.rand, 0x9E3779B9)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Empty value of each variable kind (K1: number, text, bool, list; flag = text, counter = number). */
/** «Вопрос игроку с вариантами»: name, question, buttons. */
export const ASK_LIMITS = Object.freeze({id: 40, text: 500, options: 12, option: 100});
// owner 2027-01-01: how loudly an interactive panel calls the player — ready levels, never the scenario's own CSS (D-068),
// as notification importance in Android; the list is open for more levels when a game needs them
export const EMPHASIS = Object.freeze(['quiet', 'normal', 'strong']);
export const POPUP_LIMITS = Object.freeze({text: 1000, queue: 10});

export const VAR_EMPTY = Object.freeze({counter: 0, number: 0, flag: null, text: null, bool: false, list: []});

// Items (K2): where each one is and its properties now (properties may change in the game).
// Item classes and instances (owner 2026-12-06): a class is no thing — only its instances (made in the studio, or by
// «создать копию» in the game) are things. An instance starts with the class's props overridden by its own.
function initialItems(quest) {
  const out = {};
  const classes = new Map((quest.items || []).filter(i => !i.of).map(i => [i.id, i]));
  for (const it of quest.items || []) {
    if (!it.of) continue;
    const w = it.start || {where: 'nowhere'};
    out[it.id] = {at: w.where === 'step' ? `step:${w.step}` : w.where, props: structuredClone({...(classes.get(it.of)?.props || {}), ...(it.props || {})}), tpl: it.of};
  }
  return out;
}

function initialVars(quest) {
  const vars = {};
  for (const v of quest.vars || []) vars[v.id] = structuredClone(v.initial ?? VAR_EMPTY[v.kind] ?? null);
  return vars;
}

const checksOf = node => node?.checks?.list || [];
const parallelOf = (quest, id) => quest.nodes.find(n => n.type === 'parallel' && (n.tasks || []).includes(id)) || null;

function need(node) {
  const n = node.checks?.need ?? 'all';
  const total = checksOf(node).length;
  if (n === 'any') return Math.min(1, total);
  if (Number.isInteger(n)) return Math.min(n, total);
  return total;
}

export function apply(quest, prev, event) {
  quest = upgraded(quest); // a quest saved before activities plays as a world with one activity
  const st = structuredClone(prev);
  const notes = [];
  let inDialog = false, handOff = null; // showOnMap: only from a dialogue — the player chose that answer
  const talksLater = []; // talk() from the script starts after the handlers (their memory is saved first)
  let speaker = null; // D-056: the character whose button the running handler answers (ask() names it)
  let source = 'script'; // D-065: whose map restriction a command sets — a zone's entry/exit handler, else the script
  const at = Number.isFinite(event?.at) ? event.at : st.lastAt ?? 0;
  st.lastAt = at;
  const settings = settingsOf(quest);
  const note = n => notes.push(n);
  const diary = (kind, node, text, extra = {}) => st.diary.push({at, kind, node, text, ...extra});
  // Transactions (owner 2026-12-07 «Делаем», D-034): the scenario's reaction to one event, and one step of a talk, is
  // all or nothing — the unit of work of the industry (ACID, atomic trades of game economies). An error inside undoes
  // everything the scenario did there: variables, things and copy counters, the code's memory, the diary, messages,
  // sounds, timers, luck, the events it raised (never published as done). The player's own action stays.
  const begin = () => ({st: structuredClone(st), notes: notes.length, talksLater: talksLater.length});
  const rollback = tx => {
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, structuredClone(tx.st));
    notes.length = tx.notes;
    talksLater.length = tx.talksLater;
  };

  const ctxFor = (id, result = {}) => {
    const a = st.active[id] || st.waiting[id] || {};
    return {vars: st.vars, result, now: at, since: a.progressAt ?? a.since, pos: st.pos, place: nodeOf(quest, id)?.place,
      timeZone: settings.timeZone};
  };

  // --- moving through the graph -----------------------------------------------------------------------------------
  function enter(id, depth = 0) {
    if (depth > 200 || st.ended) return; // a loop of message nodes cannot hang the phone
    const node = nodeOf(quest, id);
    if (!node) { note({type: 'refused', reason: 'unknown-node', node: id}); return; }
    delete st.waiting[id];
    if (node.type === 'finish') {
      // Free Play (owner 2026-12-05): a finish ends its activity, not the world — zones, characters, timers, other
      // activities go on; the first «выполнена» finish is the player's result (rating). «ends: true» also ends the game.
      const result = node.result === 'failed' ? 'failed' : 'done';
      if (result === 'done') st.finished ??= {node: id, at, ...(node.activity ? {activity: node.activity} : {})};
      diary('finish', id, node.text || '', {result, ...(node.activity ? {activity: node.activity} : {})});
      note({type: 'finished', node: id, value: result});
      stopActivity(node.activity, result, id);
      if (node.ends) endGame(node.text || '');
      return;
    }
    if (node.type === 'message') {
      diary('message', id, node.text || '', node.burn ? {burn: true} : {});
      note({type: 'message', node: id});
      route(id, {}, depth + 1);
      return;
    }
    if (node.type === 'gather') { route(id, {}, depth + 1); return; } // team gathering comes with teams (Э4)
    st.active[id] = {type: node.type, since: at, progressAt: at, rev: node.revision ?? 1};
    if (node.type === 'task') {
      Object.assign(st.active[id], {checks: {}, answer: null, attempts: 0, inside: false, goodSince: null, distance: null});
      diary('task', id, storyText(quest, st, node.text || ''), {title: storyText(quest, st, node.title || '')});
    } else if (node.type === 'choice') {
      st.active[id].left = (node.options || []).filter(o => !st.closed.includes(`${id}>${o}`));
      if (node.text) diary('task', id, storyText(quest, st, node.text), {title: storyText(quest, st, node.title || '')});
    } else if (node.type === 'parallel') {
      st.active[id].count = 0;
      if (node.text) diary('task', id, storyText(quest, st, node.text), {title: storyText(quest, st, node.title || '')});
      for (const t of node.tasks || []) enter(t, depth + 1);
    }
    note({type: 'opened', node: id});
  }

  function route(id, result, depth = 0) {
    for (const e of edgesFrom(quest, id)) {
      if (!evaluate(e.when, ctxFor(id, result))) continue;
      doEffects(e.do, e.from);
      enter(e.to, depth);
      return true;
    }
    if (!edgesFrom(quest, id).length) return false;
    st.waiting[id] = {since: at, result};
    note({type: 'waiting', node: id});
    return false;
  }

  function doEffects(effects, from) {
    if (!effects) return;
    // K1: a value may be a formula ({"+": [{"var": "money"}, 300]}); each one sees the variables as they are now
    for (const [k, v] of Object.entries(effects.set || {})) st.vars[k] = calc(v, st.vars);
    for (const [k, v] of Object.entries(effects.add || {})) st.vars[k] = Number(st.vars[k] ?? 0) + (Number(calc(v, st.vars)) || 0);
    if (Number.isFinite(effects.points) && scoringOf(nodeOf(quest, from)) !== 'none') {
      st.points += effects.points;
      actPoints(nodeOf(quest, from)?.activity, effects.points, `step:${from}`);
      diary('points', from, '', {points: effects.points});
    }
    if (effects.message) enter(effects.message);
  }

  // Free Play (owner 2026-12-06): points are a property of an activity («Баллы» in its panel); the quest-wide
  // settings.scoring is only the default for steps outside activities (engine tests keep using it)
  function scoringOf(node) {
    const act = node?.activity && (quest.activities || []).find(a => a.id === node.activity);
    return act?.scoring || settings.scoring || 'none';
  }
  // Free Play (owner 2026-12-06): a task gives its base points; time bonuses and penalties are blocks now
  function pointsFor(node) {
    if (scoringOf(node) === 'none') return 0;
    return Number(node.points?.base) || 0;
  }

  function leave(id, result) {
    const node = nodeOf(quest, id);
    const a = st.active[id];
    delete st.active[id];
    const par = parallelOf(quest, id);
    if (par && st.active[par.id]) {
      const pa = st.active[par.id];
      pa.count += 1;
      const target = par.need === 'all' || par.need === undefined ? (par.tasks || []).length : Number(par.need);
      if (pa.count >= target) {
        for (const t of par.tasks || []) if (st.active[t]) { delete st.active[t]; note({type: 'closed', node: t}); }
        st.done[par.id] = {at, ms: at - pa.since};
        delete st.active[par.id];
        route(par.id, {});
      }
      return;
    }
    route(id, result);
    void a;
  }

  function complete(id) {
    const node = nodeOf(quest, id);
    const a = st.active[id];
    const pts = pointsFor(node);
    st.points += pts;
    actPoints(node?.activity, pts, `task:${id}`);
    // a check point of the protocol: which step, when, with which checks
    const run = node?.activity && st.acts?.[node.activity];
    if (run?.state === 'running' && (run.kp ??= []).length < ACT_LOG) run.kp.push({step: id, at, points: pts, checks: Object.keys(a.checks || {}).filter(k => a.checks[k] === 'ok')});
    st.done[id] = {at, ms: at - a.since, points: pts};
    if (pts) diary('points', id, '', {points: pts});
    note({type: 'completed', node: id, points: pts});
    leave(id, {checks: a.checks, answer: a.answer});
  }

  function satisfied(id) {
    const node = nodeOf(quest, id);
    const ok = Object.values(st.active[id].checks).filter(v => v === 'ok').length;
    return ok >= need(node);
  }

  function progress(id) {
    st.active[id].progressAt = at;
    if (satisfied(id)) complete(id);
  }

  function retryWaiting() {
    for (const [id, w] of Object.entries(st.waiting)) {
      for (const e of edgesFrom(quest, id)) {
        if (!evaluate(e.when, {...ctxFor(id, w.result), since: w.since})) continue;
        delete st.waiting[id];
        doEffects(e.do, id);
        enter(e.to);
        break;
      }
    }
  }

  // --- events -------------------------------------------------------------------------------------------------------
  const task = id => (st.active[id]?.type === 'task' ? nodeOf(quest, id) : null);
  function itemOf(item) {
    st.items ??= {};
    const v = st.items[String(item)];
    if (!v) throw new Error(`no item ${item}`);
    return v;
  }
  function setOwn(item, key, value, max) {
    const v = itemOf(item);
    const s = value === null || value === undefined ? '' : String(value).slice(0, max);
    if (s.trim() === '') delete v[key]; else v[key] = s;
  }
  // П2: a thing's properties, or a zone's / character's / activity's own (from the quest, then changed in play)
  function propsOf(obj) {
    const id = String(obj ?? '');
    if (st.items?.[id]) return itemOf(id).props;
    const def = (quest.zones || []).find(z => z.id === id) || (quest.characters || []).find(c => c.id === id) || (quest.activities || []).find(a => a.id === id);
    if (!def) throw new Error(`no object ${id}`);
    return ((st.oprops ??= {})[id] ??= structuredClone(def.props || {}));
  }
  function classThings(cls) {
    const c = String(cls);
    if (!(quest.items || []).some(i => !i.of && i.id === c)) throw new Error(`no item class ${c}`);
    // copies first (made in play), then the declared instances: the backpack keeps its story items longest
    const ids = itemIds(quest, st).filter(id => st.items[id]?.at === 'player' && st.items[id]?.tpl === c);
    return [...ids.filter(id => id.includes('#')), ...ids.filter(id => !id.includes('#'))];
  }
  function moveItem(item, to) {
    const v = itemOf(item);
    if (v.at === to) return;
    const was = v.at;
    v.at = to;
    const title = itemDef(quest, st, item)?.title || String(item);
    // a zone is a trigger for things too (D-041; Unity OnTriggerEnter, Godot body_entered): the thing is the handler's
    // argument. The old place is left first, then the new one is entered (zone to zone: «left A», «came into B»);
    // the same place again — nothing (returned above)
    const zoneAt = a => (typeof a === 'string' && a.startsWith('step:') && (quest.zones || []).some(z => z.id === a.slice(5)) ? a.slice(5) : null);
    if (was === 'player') { diary('item', null, title, {item: String(item), got: false}); note({type: 'item-lost', node: String(item)});
      if (st.hand === String(item)) { delete st.hand; note({type: 'hand', node: String(item), value: null, lost: true}); } } // D-079: it left the hand too (taken away, not put away)
    if (zoneAt(was)) note({type: 'item-zone-out', node: zoneAt(was), value: String(item)});
    if (zoneAt(to)) note({type: 'item-zone-in', node: zoneAt(to), value: String(item)});
    if (to === 'player') { diary('item', null, title, {item: String(item), got: true}); note({type: 'item-got', node: String(item)}); }
  }
  const charOf = id => {
    if (!characterOf(quest, id)) throw new Error(`no character ${id}`);
    st.chars ??= {};
    return (st.chars[String(id)] ??= {inside: false, goodSince: null});
  };
  const refuse = reason => note({type: 'refused', reason, node: event.node});

  if (st.ended && event.type !== 'tick') { refuse('finished'); return {state: st, notes}; }
  if (!st.startedAt && event.type !== 'start') { refuse('not-started'); return {state: st, notes}; }

  switch (event.type) {
    case 'start':
      if (st.startedAt) { refuse('started'); break; }
      st.startedAt = at;
      // Free Play stage 2: activities «сразу» start with the game; «кубиком» ones wait for startActivity
      for (const a of quest.activities || []) if (a.launch !== 'block') startActivity(a.id);
      break;

    case 'gps': {
      st.pos = {lat: event.lat, lon: event.lon, accuracy: event.accuracy, at};
      if (st.fog?.on) fogVisit(st.fog, st.pos); // Free Play stage 3: the fog opens around the walked way
      // a course (owner 2027-01-02): the metres walked since the leg began — pace counting of orienteering; a fix
      // counts when it is sure (±25 m) and moved ≥ 3 m, so a standing phone's jitter adds nothing
      if (st.course && Number.isFinite(event.lat) && !(event.accuracy > COURSE_ACC_M)) {
        const c = st.course;
        if (!c.last) c.last = {lat: event.lat, lon: event.lon};
        else { const d = distanceM(c.last, st.pos); if (d >= COURSE_STEP_M) { c.walked = (c.walked || 0) + d; c.last = {lat: event.lat, lon: event.lon}; } }
      }
      // navigation (owner 2026-12-06): «ближе / дальше» against the last distance that differed by TREND_M
      if (st.nav) {
        // D-115: inside the sectors — the arrow goes out; out of them by more than the margin — it comes back
        if (st.nav.cells) {
          const out = sectorDistance(st.nav.cells, st.pos);
          if (out === 0) { if (!st.nav.inArea) st.nav.left = false; st.nav.inArea = true; }
          else if (out > SECTOR_MARGIN_M && st.nav.inArea) { st.nav.inArea = false; st.nav.left = true; }
        }
        // the trend of a search area: outside — against its sectors' centre («ближе» must not give the goal away);
        // inside — against the goal itself: «тепло / холодно» is the search (owner 2027-01-01: «не могу найти тайник»)
        const d = st.nav.cells && !st.nav.inArea ? distanceM(st.pos, st.nav.aim) : goalDistance(goalPlace(quest, st, st.nav.target), st.pos);
        if (st.nav.cells && st.nav.was !== st.nav.inArea) { st.nav.was = st.nav.inArea; st.nav.last = d; st.nav.trend = null; }
        if (d === null) st.nav.trend = null;
        else if (!Number.isFinite(st.nav.last)) st.nav.last = d;
        else if (Math.abs(d - st.nav.last) >= TREND_M) { st.nav.trend = d < st.nav.last ? 'closer' : 'farther'; st.nav.last = d; }
      }
      for (const [id, a] of Object.entries(st.active)) {
        const node = task(id);
        if (!node || !checksOf(node).some(c => c.kind === 'gps') || a.checks.gps === 'ok' || !['circle', 'object'].includes(node.place?.kind)) continue;
        const r = arrivalStep(node.place, st.pos, at, a);
        if (r.inside && !a.inside) note({type: 'arrived', node: id});
        if (!r.inside && a.inside) note({type: 'left', node: id});
        Object.assign(a, {inside: r.inside, goodSince: r.goodSince, distance: r.distance});
      }
      // K3 zones: the same arrival rules as a task's place (fresh, accurate, steady GPS; a margin to leave)
      st.zones ??= {};
      for (const z of quest.zones || []) {
        const prevZ = st.zones[z.id] || {inside: false, goodSince: null};
        if (prevZ.off) continue; // «выключить зону»: it does not fire even with the player inside
        const r = arrivalStep(zonePlace(quest, st, z), st.pos, at, prevZ);
        if (r.inside && !prevZ.inside) {
          note({type: 'zone-in', node: z.id});
          // «звук при входе» (D-049): the player notices the object; once per entering, never for a hidden zone
          if (z.alert && (prevZ.shown ?? z.visible)) { note({type: 'sound', node: ZONE_ALERT_SOUND}); note({type: 'vibrate', node: z.id}); }
        }
        if (!r.inside && prevZ.inside) { note({type: 'zone-out', node: z.id}); withdrawAsks('zone', z.id); }
        st.zones[z.id] = {...prevZ, inside: r.inside, goodSince: r.goodSince};
      }
      guardMinigame();
      // K4 characters: «рядом» by the same arrival rules (their commands show only then)
      st.chars ??= {};
      for (const c of quest.characters || []) {
        const prevC = st.chars[c.id] || {inside: false, goodSince: null};
        const r = arrivalStep(charPlace(quest, st, c.id), st.pos, at, prevC);
        if (r.inside && !prevC.inside) note({type: 'char-near', node: c.id});
        if (!r.inside && prevC.inside) { note({type: 'char-far', node: c.id}); withdrawAsks('char', c.id); }
        st.chars[c.id] = {...prevC, inside: r.inside, goodSince: r.goodSince};
        // walked away from the one he talks to: the conversation ends, as in Skyrim / Fallout (QA 2026-12-09); the
        // exit buffer of the arrival rules keeps GPS jitter at the border from cutting it
        if (!r.inside && prevC.inside && st.talk?.local && st.talk.char === c.id) { delete st.talk; note({type: 'dialog-ended', node: c.id}); }
      }
      break;
    }

    case 'command': {
      // K4 (Wherigo Commands): a button of a character (only near) or of an item (in the backpack; «Взять» on the spot)
      const obj = String(event.obj ?? '');
      const cmdId = String(event.command ?? '');
      const char = characterOf(quest, obj);
      const item = st.items?.[obj] ? itemDef(quest, st, obj) : null;
      const zone = !char && !item ? zoneDef(quest, obj) : null;
      if (zone) {
        // a zone's button (D-049): presence checked again at the press, with the same rules as the engine's «inside»
        const zs = st.zones?.[obj] || {};
        const cmd = zone.commands?.find(c => c.id === cmdId);
        if (cmd && commandReason(quest, st, obj, cmdId) !== null) { note({type: 'refused', reason: 'command-off', node: `${obj}>${cmdId}`, why: commandReason(quest, st, obj, cmdId), title: cmd.title || cmdId}); break; }
        if (!cmd || !commandOn(quest, st, obj, cmdId)) { refuse('no-such-command'); break; }
        if (!zs.inside || zs.off || !zoneShown(quest, st, obj)) { refuse('not-inside'); break; }
        if (zs.locked) { refuse('locked'); break; }
        diary('command', null, `${cmd.title}: ${zs.title ?? (zone.title || obj)}`, {obj, command: cmdId});
        note({type: 'command', node: `${obj}>${cmdId}`, value: null, subject: obj});
        break;
      }
      if (!char && !item) { refuse('no-such-object'); break; }
      // «Поговорить» (Ink dialogue, owner 2026-12-06): a character with a dialogue, the player near
      if (char && cmdId === TALK && char.dialog) {
        if (!(charShown(quest, st, obj) && st.chars?.[obj]?.inside)) { refuse('not-near'); break; }
        startTalk(obj, {local: true}); // the player came and talks: bound to being near
        break;
      }
      if (item && cmdId === TAKE) {
        if (!itemNear(quest, st, obj) || !commandOn(quest, st, obj, TAKE)) { refuse('not-near'); break; }
        moveItem(obj, 'player');
        note({type: 'command', node: `${obj}>${TAKE}`, value: null, subject: obj});
        break;
      }
      const cmd = (char || item).commands?.find(c => c.id === cmdId);
      if (cmd && commandReason(quest, st, obj, cmdId) !== null) { note({type: 'refused', reason: 'command-off', node: `${obj}>${cmdId}`, why: commandReason(quest, st, obj, cmdId), title: cmd.title || cmdId}); break; }
      if (!cmd || !commandOn(quest, st, obj, cmdId)) { refuse('no-such-command'); break; }
      if (char && !(charShown(quest, st, obj) && st.chars?.[obj]?.inside)) { refuse('not-near'); break; }
      if (item && st.items?.[obj]?.at !== 'player') { refuse('not-carried'); break; }
      let target = null;
      if (cmd.with) {
        target = String(event.with ?? '');
        if (!targetsOf(quest, st, obj, cmd.with).some(x => x.id === target)) { refuse('no-such-target'); break; }
      }
      const name = id => characterOf(quest, id)?.title || itemDef(quest, st, id)?.title || id;
      diary('command', null, target ? `${cmd.title}: ${name(obj)} → ${name(target)}` : `${cmd.title}: ${name(obj)}`, {obj, command: cmdId});
      note({type: 'command', node: `${obj}>${cmdId}`, value: target, subject: obj});
      break;
    }

    case 'confirm': {
      const node = task(event.node);
      const a = st.active[event.node];
      if (!node || !checksOf(node).some(c => c.kind === 'gps')) { refuse('no-gps-check'); break; }
      if (!a.inside) { refuse('not-inside'); break; }
      a.checks.gps = 'ok';
      note({type: 'checked', node: event.node, kind: 'gps'});
      progress(event.node);
      break;
    }

    case 'submit': {
      const node = task(event.node);
      const check = node && checksOf(node).find(c => c.kind === event.kind);
      if (!check || !['code', 'qr', 'answer'].includes(check.kind)) { refuse('no-such-check'); break; }
      const a = st.active[event.node];
      if (a.checks[check.kind] === 'ok') { refuse('already'); break; }
      const want = check.kind === 'answer' ? (check.values || []) : [check.value];
      const got = normalizeAnswer(event.value);
      const right = want.some(v => normalizeAnswer(v) === got && got !== '');
      if (right) {
        a.checks[check.kind] = 'ok';
        if (check.kind === 'answer') a.answer = 'right';
        note({type: 'checked', node: event.node, kind: check.kind});
        progress(event.node);
      } else {
        a.attempts += 1;
        a.checks[check.kind] = 'wrong';
        if (check.kind === 'answer') a.answer = 'wrong';
        note({type: 'wrong', node: event.node, kind: check.kind, attempts: a.attempts});
        if (Number.isInteger(check.attempts) && a.attempts >= check.attempts) {
          st.done[event.node] = {at, ms: at - a.since, points: 0, failed: true};
          note({type: 'failed', node: event.node});
          leave(event.node, {checks: a.checks, answer: 'wrong'});
        }
      }
      break;
    }

    case 'choose': {
      const node = nodeOf(quest, event.node);
      const a = st.active[event.node];
      if (node?.type !== 'choice' || !a?.left?.includes(event.option)) { refuse('no-such-option'); break; }
      const edge = edgesFrom(quest, node.id).find(e => e.to === event.option && evaluate(e.when, ctxFor(node.id)));
      if (node.closeOthers === false) {
        st.closed.push(`${node.id}>${event.option}`);
        a.left = a.left.filter(o => o !== event.option);
        if (!a.left.length) delete st.active[node.id];
      } else delete st.active[node.id];
      diary('choice', node.id, optionTitle(quest, node, event.option), {option: event.option});
      if (edge) doEffects(edge.do, node.id);
      enter(event.option);
      break;
    }

    case 'focus': {
      // D-057: the player pins the goal he follows (📌, the tracked quest of Witcher 3 / RDR2); only an open task
      const id = String(event.node ?? '');
      if (!st.active[id] || st.active[id].type !== 'task') { refuse('not-open'); break; }
      st.focus = id;
      break;
    }
    case 'tab-seen': {
      // D-067: the player opened a tab — its hint dot goes
      const k = String(event.tab ?? '');
      if (st.tabHints?.[k]) { delete st.tabHints[k]; if (!Object.keys(st.tabHints).length) delete st.tabHints; }
      break;
    }
    case 'dismiss': {
      // «Ознакомлен» on a notification of «Сейчас» (QA 2026-12-09): only what is shown goes; the history, the result
      // and its consequences stay. Kept in the save — a closed one does not come back after a reload
      const id = String(event.id ?? '').slice(0, 120);
      if (!id) { refuse('no-id'); break; }
      st.dismissed = [...(st.dismissed || []).filter(x => x !== id), id].slice(-200);
      break;
    }

    case 'abandon': {
      // «Отказаться» in the card of a running activity (D-043, «Abandon quest» of WoW / ESO): only where the scenario
      // allows it; the same end as «провалить активность» — one «активность закончилась: провалена», one penalty
      const act = (quest.activities || []).find(a => a.id === event.activity);
      if (!act) { refuse('no-such-activity'); break; }
      if (!act.abandon) { refuse('no-abandon'); break; }
      if (st.acts?.[act.id]?.state !== 'running') { refuse('not-running'); break; }
      endActivity(act.id, 'failed', 'abandon');
      break;
    }

    case 'hand': {
      // D-079: the player takes a thing in hand (it must be in the backpack and worn in hand) or puts it away (item null)
      const id = event.item == null || event.item === '' ? null : String(event.item);
      if (id && (st.items?.[id]?.at !== 'player' || wearOf(quest, st, id) !== 'hand')) { refuse('not-for-hand'); break; }
      const was = handItem(st);
      if (was === id) break;
      if (id) st.hand = id; else delete st.hand;
      if (was) note({type: 'hand', node: was, value: null});
      if (id) note({type: 'hand', node: id, value: id});
      break;
    }

    case 'close-popup': {
      // «сообщение на экране»: the player pressed OK (or closed a timed one early)
      const i = (st.popups || []).findIndex(m => m.name === String(event.name ?? ''));
      if (i < 0) { refuse('no-such-popup'); break; }
      const [m] = st.popups.splice(i, 1);
      note({type: 'popup-closed', node: m.name});
      break;
    }

    case 'talk-choice': {
      const i = Number(event.option);
      if (!st.talk || !Number.isInteger(i) || i < 0 || i >= st.talk.choices.length) { refuse('no-such-answer'); break; }
      // every action is validated when it is made, not only when the menu opened: away from the character — no deal
      if (st.talk.local && !(charShown(quest, st, st.talk.char) && st.chars?.[st.talk.char]?.inside)) {
        const char = st.talk.char; delete st.talk; note({type: 'dialog-ended', node: char}); refuse('not-near'); break;
      }
      diary('talk', null, st.talk.choices[i], {char: st.talk.char, me: true});
      talkStep(st.talk.char, d => d.choose(i));
      // owner 2026-12-31 (D-112): the last answer with nothing said after it closes the talk — no «Закончить разговор»
      if (st.talk?.ended && !st.talk.lines.length) { const char = st.talk.char; delete st.talk; note({type: 'dialog-ended', node: char}); }
      break;
    }
    // a teammate's (or own) ping reached this phone (stage 5a): the scenario hears it — onPing(kind, function (who) {…})
    case 'ping': {
      if (!PING_KINDS[String(event.kind)]) { refuse('no-such-ping'); break; }
      note({type: 'pinged', node: String(event.kind), value: String(event.by ?? ''), subject: event.mine ? 'me' : 'mate'});
      break;
    }
    // a mini-game ended on the phone: solved or the player gave up (the screen reports, the engine decides)
    case 'minigame-end': {
      const m = st.mini;
      if (!m || m.name !== String(event.name ?? '') || !['solved', 'gaveup'].includes(String(event.result))) { refuse('no-minigame'); break; }
      if (m.away && event.result === 'solved') { refuse('minigame-away'); break; } // D-062: no solving outside the zone
      delete st.mini;
      note({type: 'minigame-ended', node: m.name, value: String(event.result)});
      break;
    }
    // the puzzle's progress (the collection's own save file): back after the app was closed or reloaded
    case 'minigame-save': {
      const m = st.mini;
      const save = String(event.save ?? '');
      if (!m || m.name !== String(event.name ?? '') || save.length > MINIGAME_LIMITS.save) { refuse('no-minigame'); break; }
      m.save = save;
      break;
    }
    // D-110 «Не могу подойти → другое место»: the goal's zone moves to its next spare spot on the same ways; the
    // characters standing there go with it; the search area is laid anew. Logged for the organizer (the report).
    case 'relocate': {
      const id = String(event.target ?? st.nav?.target ?? '');
      const z = zoneDef(quest, id);
      const used = st.zones?.[id]?.moved ?? 0;
      if (!z || !(z.alternates || []).length || used >= z.alternates.length || st.zones?.[id]?.inside) { refuse('no-other-place'); break; }
      const from = zonePlace(quest, st, z), to = z.alternates[used];
      const zs = (st.zones ??= {})[id] ??= {};
      zs.place = {...structuredClone(z.place), lat: to.lat, lon: to.lon}; zs.moved = used + 1; zs.why = String(event.why ?? '').slice(0, 20); // the studio's layout shows the reason
      for (const c of z.carries || []) { const ch = (st.chars ??= {})[c] ??= {}; ch.place = structuredClone(zs.place); ch.inside = false; ch.goodSince = null; }
      if (st.nav?.target === id && st.nav.cells) {
        const sc = sectorCover(zs.place, `${st.seed}|${id}|${used + 1}`);
        st.nav.cells = sc.cells; st.nav.aim = sc.centre; st.nav.inArea = st.pos ? sectorDistance(sc.cells, st.pos) === 0 : false; st.nav.left = false;
        st.nav.last = st.pos ? distanceM(st.pos, sc.centre) : null; st.nav.trend = null;
      }
      note({type: 'relocated', node: id, value: String(event.why ?? ''), from: {lat: from.lat, lon: from.lon}});
      diary('relocated', null, z.title || id, {zone: id});
      break;
    }
    // «Показать на карте» from a dialogue was done: the phone opened the map on the place
    case 'map-ask-done': {
      if (!st.mapAsk) { refuse('no-map-ask'); break; }
      delete st.mapAsk;
      break;
    }
    case 'talk-close': {
      if (!st.talk) { refuse('no-talk'); break; }
      const char = st.talk.char;
      delete st.talk;
      note({type: 'dialog-ended', node: char});
      break;
    }

    case 'answer': {
      // «Вопрос игроку с вариантами» (Wherigo Input / MultipleChoice): the script asked, the player pressed a button
      st.asks ??= {};
      const q = st.asks[String(event.ask)];
      const i = Number(event.option);
      if (!q || !Number.isInteger(i) || i < 0 || i >= q.options.length) { refuse('no-such-answer'); break; }
      delete st.asks[String(event.ask)];
      diary('answer', null, q.options[i], {ask: String(event.ask)});
      note({type: 'answered', node: String(event.ask), value: q.values ? q.values[i] : q.options[i]});
      break;
    }

    case 'organizer':
      if (event.action === 'end') { endGame(String(event.text || '')); diary('organizer', null, '', {action: 'end'}); }
      else if (event.action === 'message') { diary('message', null, String(event.text || ''), {from: 'organizer'}); note({type: 'message', node: null}); }
      else refuse('unknown-action');
      break;

    case 'tick':
      break;

    // the player's name or team changed (the lab renames a virtual player / moves him to another team)
    case 'profile':
      st.me = cleanProfile({...st.me, ...event});
      break;

    default:
      refuse('unknown-event');
  }

  if (!st.ended) { retryWaiting(); fireTimers(); expireMinigameAway(); expirePopups(); expireActivities(); }
  if (quest.script?.code) scriptStep();
  st.seq += 1;
  return {state: st, notes};

  // Activities (Free Play stage 2): independent chains, each with its own start and finishes.
  function startActivity(id) {
    const act = (quest.activities || []).find(a => a.id === id);
    if (!act || st.ended) return false;
    st.acts ??= {};
    const cur = st.acts[id];
    if (cur?.state === 'running' || (cur && !act.repeat)) return false;
    // «можно повторять»: a new run from the first step; the best run so far is kept
    if (cur) for (const n of quest.nodes) if (n.activity === id) { delete st.done[n.id]; delete st.progress?.[n.id]; st.closed = st.closed.filter(c => !c.startsWith(`${n.id}>`)); }
    st.acts[id] = {state: 'running', since: at, runs: (cur?.runs ?? 0) + 1, points: 0, kp: [], log: [], history: cur?.history || []};
    diary('activity', null, act.title || id, {activity: id});
    note({type: 'activity-started', node: id});
    if (act.start) enter(act.start);
    return true;
  }
  function zoneOf(zone) {
    const id = String(zone ?? '');
    if (!(quest.zones || []).some(z => z.id === id)) throw new Error(`no zone ${zone}`);
    st.zones ??= {};
    return (st.zones[id] ??= {inside: false, goodSince: null});
  }
  // a place for the fog: a zone, a step, a character — or the player («player»)
  function placeOf(where) {
    const w = String(where ?? '');
    const place = w === 'player' ? st.pos : (quest.zones || []).find(z => z.id === w)?.place || nodeOf(quest, w)?.place || charPlace(quest, st, w);
    if (!Number.isFinite(place?.lat)) throw new Error(`no place ${where}`);
    return place;
  }
  function hudOver(id) {
    const key = String(id ?? '');
    if (!(quest.hud || []).some(x => x.id === key)) throw new Error(`no indicator «${key}»`);
    st.hud ??= {};
    return (st.hud[key] ??= {});
  }
  function activityId(id) {
    const key = String(id ?? '');
    if (!(quest.activities || []).some(a => a.id === key)) throw new Error(`no activity «${key}»`);
    return key;
  }
  // a block ends a running activity: like its finish, without a finish step
  function endActivity(id, result, reason = 'block') {
    if (st.ended || st.acts?.[id]?.state !== 'running') return false;
    if (result === 'done') st.finished ??= {node: null, at, activity: id};
    const title = (quest.activities || []).find(a => a.id === id)?.title || id;
    diary('finish', null, title, {result, activity: id, ...(reason === 'abandon' ? {abandon: true} : {})});
    return stopActivity(id, result, null, reason);
  }
  // Objective counters (D-043): st.progress[task][label] = {n, of}, in the order they were first set
  function setProgress(step, label, n, of) {
    const id = String(step ?? '');
    if (nodeOf(quest, id)?.type !== 'task') throw new Error(`no task ${step}`);
    const name = String(label ?? '').trim().slice(0, 60);
    if (!name) throw new Error(`setProgress ${id}: name the counter`);
    const num = Number(n); const max = Number(of);
    if (!Number.isFinite(num) || !Number.isFinite(max) || max < 1 || max > 100000) throw new Error(`setProgress ${id}: n of N, N 1…100000`);
    if (!st.active[id]) return false;
    st.progress ??= {};
    const was = readyOf(id);
    st.progress[id] = {...st.progress[id], [name]: {n: Math.max(0, Math.round(num)), of: Math.round(max)}};
    const now = readyOf(id);
    if (now !== was) readyChanged(id, now);
    return true;
  }
  function readyOf(id) {
    const lines = Object.values(st.progress?.[id] || {});
    return lines.length > 0 && lines.every(l => l.n >= l.of);
  }
  // «готово к сдаче» came or went: the player is told to go back to the customer (a message on the screen), the
  // diary keeps both; nothing is completed
  function readyChanged(id, ready) {
    const node = nodeOf(quest, id);
    const act = (quest.activities || []).find(a => a.id === node?.activity);
    const customer = act?.customer ? (quest.characters || []).find(c => c.id === act.customer)?.title || act.customer : '';
    const key = `ready:${id}`;
    st.popups = (st.popups || []).filter(m => m.name !== key);
    if (ready) st.popups = [...st.popups, {name: key, kind: 'ready', text: node.title || id, customer, at, until: at + 10000}].slice(-POPUP_LIMITS.queue);
    diary(ready ? 'ready' : 'unready', id, node.title || id, customer ? {customer} : {});
    note({type: ready ? 'task-ready' : 'task-unready', node: id});
  }
  // the activity's own score with its reason (protocol, 2г-1): task:<id> · hint:<id> · step:<id> · block
  function actPoints(id, n, why) {
    const a = id && st.acts?.[id];
    // running, or ended this very moment (a handler of its last task or of its end still counts for the run)
    if (!(a && (a.state === 'running' || a.at === at) && Number.isFinite(n) && n)) return;
    a.points = (a.points ?? 0) + n;
    if ((a.log ??= []).length < ACT_LOG) a.log.push({at, n, why});
    const last = a.state !== 'running' ? a.history?.at(-1) : null;
    if (last && last.n === a.runs) { last.points = a.points; last.log = [...a.log]; }
  }
  // «лимит времени»: a running activity past its limit is failed (the screen shows the time left)
  function expireActivities() {
    for (const a of quest.activities || []) {
      const s = st.acts?.[a.id];
      if (s?.state === 'running' && a.timeLimit > 0 && at >= s.since + a.timeLimit * 1000) {
        diary('timeout', null, a.title || a.id, {activity: a.id});
        stopActivity(a.id, 'failed', null, 'timeout');
      }
    }
  }
  // done / failed: its open steps close (free tasks stay — they are the world's); a finish step names itself
  function stopActivity(id, result, node = null, reason = 'finish') {
    const ofIt = k => id === undefined || nodeOf(quest, k)?.activity === id;
    for (const k of Object.keys(st.active)) if (ofIt(k)) delete st.active[k];
    for (const k of Object.keys(st.waiting)) if (ofIt(k)) delete st.waiting[k];
    const cur = st.acts?.[id];
    if (id === undefined || cur?.state !== 'running') return false;
    st.acts[id] = {...cur, state: result, at, reason, ...(node ? {node} : {})};
    // the protocol: every run of the activity, newest last (2г-1)
    const run = {n: cur.runs ?? 1, since: cur.since, at, ms: at - cur.since, state: result, reason, points: cur.points ?? 0,
      kp: cur.kp || [], log: cur.log || [], ...(node ? {node} : {})};
    st.acts[id].history = [...(cur.history || []), run].slice(-ACT_RUNS);
    note({type: 'activity-ended', node: id, value: result});
    return true;
  }

  // The end of the game (Free Play: only by the «завершить игру» block, the organizer, or a finish marked «ends»).
  function endGame(text) {
    if (st.ended) return;
    st.ended = {at, text: String(text || '').slice(0, 2000)};
    st.active = {};
    st.waiting = {};
    st.asks = {};
    st.popups = [];
    st.timers = {};
    note({type: 'ended', node: null});
  }

  // timed messages leave the screen by themselves (no event: «когда закрыл» is for the OK ones and early closes)
  function expirePopups() {
    if (st.popups?.length) st.popups = st.popups.filter(m => !(Number.isFinite(m.until) && m.until <= at));
  }

  // D-077: the player walked away from the place a question belongs to — it is withdrawn; the scenario hears the answer
  // ASK_LEFT («left») and may ask again on the way back (its zone entry / the character's button do that anyway)
  function withdrawAsks(kind, id) {
    for (const [key, q] of Object.entries(st.asks || {})) {
      if (q.near?.[kind] !== id) continue;
      delete st.asks[key];
      note({type: 'answered', node: key, value: ASK_LEFT});
    }
  }

  // D-062: the player left the mini-game's zone — closed at once, or a warning with a countdown; back in time → it goes on
  function guardMinigame() {
    const g = st.mini?.guard;
    if (!g) return;
    const inside = g.zones.some(id => st.zones?.[id]?.inside);
    if (!inside && !st.mini.away) {
      if (g.mode === 'close') { closeMinigame('left'); return; }
      st.mini.away = {until: at + g.seconds * 1000};
      note({type: 'minigame-away', node: st.mini.name, value: g.seconds});
    } else if (inside && st.mini.away) {
      delete st.mini.away;
      note({type: 'minigame-back', node: st.mini.name});
    }
  }
  function expireMinigameAway() {
    if (st.mini?.away && st.mini.away.until <= at) closeMinigame('left');
  }
  function closeMinigame(result) {
    const n = st.mini.name;
    delete st.mini; // the progress (its save) goes with it
    note({type: 'minigame-ended', node: n, value: result});
  }

  // K3 timers of the script: due ones ring (in order), once
  function fireTimers() {
    const due = Object.entries(st.timers || {}).filter(([, t]) => t <= at).sort(([, a], [, b]) => a - b);
    for (const [name] of due) { delete st.timers[name]; note({type: 'timer', node: name}); }
  }

  // --- Ink dialogues: start, a step (choice), the lines into the diary; an error stops the talk ------------------------
  // local — opened by the player beside the character: it ends when he walks away; a talk opened by the scenario
  // («начать диалог»: a call, a radio) is remote by the scenario's choice and is not bound to the distance
  function startTalk(char, {local = false} = {}) {
    if (st.ended) return;
    if (st.talk && st.talk.char !== char) note({type: 'dialog-ended', node: st.talk.char});
    note({type: 'dialog-started', node: char});
    talkStep(char, d => d.start());
    if (st.talk?.char === char && local) st.talk.local = true;
  }
  function talkStep(char, step) {
    const c = characterOf(quest, char);
    const api = gameApi();
    const code = quest.script?.code || '';
    // the scenario's own functions (price, buy…): one sandbox for this step, the script's memory kept after it
    let own = null;
    const mem = {load: () => st.mem ?? {}, save: m => { if (Object.keys(m).length) st.mem = m; else delete st.mem; }};
    const tx = begin(); // one step of a talk is one transaction (D-034)
    const miniBefore = st.mini;
    handOff = null; inDialog = true;
    try {
      const d = openDialog(c.dialog, {saved: st.talks?.[char] ?? null, seed: (st.seed ?? 1) + (st.rand ?? 0), functions: scriptFunctions(code),
        call: (name, args) => {
          if (DIALOG_API.includes(name)) { const v = api[name](...args); return v === undefined ? null : v; }
          own ??= scriptSession(code, api, {memory: mem});
          return own.call(name, args);
        }});
      const r = step(d);
      own?.close();
      (st.talks ??= {})[char] = r.state;
      for (const l of r.lines) diary('talk', null, l, {char});
      st.talk = {char, lines: r.lines, choices: r.choices, ended: !r.choices.length, ...(st.talk?.char === char && st.talk.local ? {local: true} : {})};
      // the talk hands the screen to the game (owner 2026-12-31, D-112; Ink + game commands as in inkle's Unity games):
      // showOnMap — the talk closes, the map opens on the place; a mini-game started here — the talk closes, the puzzle opens
      if (handOff || (st.mini && st.mini !== miniBefore)) {
        if (handOff) st.mapAsk = {id: handOff, at};
        delete st.talk; note({type: 'dialog-ended', node: char});
      }
    } catch (e) {
      rollback(tx); // nothing of this step stays: no price taken, no thing given
      delete st.talk;
      // Ink refuses an action inside text or an answer label (it may build them several times): say which and why
      const inText = /External function (\w+) could not be called because 1\) it wasn't marked as lookaheadSafe/.exec(String(e?.message));
      note(inText
        ? {type: 'script-error', reason: 'dialog/action-in-text', message: `${char}: ${inText[1]}() is called inside text or an answer label — only functions that only read may be there (pure("${inText[1]}")), an action goes on its own line «~ ${inText[1]}(…)»`}
        : {type: 'script-error', reason: e?.code || 'dialog/run', message: `${char}: ${String(e?.message || e).slice(0, 300)}`});
    } finally { inDialog = false; handOff = null; }
  }

  // the game's functions — for the scenario script and for Ink dialogues (the same API)
  function gameApi() {
    const api = {
      showOnMap: where => {
        const w = String(where ?? '');
        if (!inDialog) throw new Error('showOnMap: only in a dialogue (~ showOnMap("id")); a message shows a place with popup(…, {map: "id"})');
        if (!(quest.zones || []).some(z => z.id === w) && !characterOf(quest, w)) throw new Error(`showOnMap: no zone or character «${w}»`);
        handOff = w;
      },
      get: name => st.vars[String(name)] ?? null,
      set: (name, value) => { st.vars[String(name)] = value ?? null; },
      add: (name, n) => { st.vars[String(name)] = Number(st.vars[String(name)] ?? 0) + (Number(n) || 0); },
      say: text => { diary('message', null, String(text ?? '')); note({type: 'message', node: null}); },
      // points(n) — the player's total; points(n, activity) — also the activity's own score (counted even without
      // quest scoring: a competition inside a world keeps its own table)
      points: (n, act) => {
        if (!Number.isFinite(Number(n))) return;
        if (act !== undefined && act !== null) actPoints(activityId(act), Number(n), 'block');
        const own = act !== undefined && act !== null ? (quest.activities || []).find(a => a.id === String(act))?.scoring : null;
        if ((own || settings.scoring || 'none') === 'none') return;
        st.points += Number(n); diary('points', null, '', {points: Number(n)});
      },
      open: step => { if (st.ended) return; if (!nodeOf(quest, String(step))) throw new Error(`no step ${step}`); enter(String(step)); },
      // K2 items: where a thing is — the backpack ('player'), a step's place, or nowhere
      give: item => moveItem(item, 'player'),
      take: item => moveItem(item, 'nowhere'),
      // Free Play: a thing lies at a step's place or in a zone (owner 2026-12-06: «Предмет здесь» on the map)
      place: (item, step) => { if (!spotOf(quest, String(step))) throw new Error(`no step ${step}`); moveItem(item, `step:${step}`); },
      has: item => itemOf(item).at === 'player',
      whereIs: item => itemOf(item).at,
      backpack: () => Object.entries(st.items || {}).filter(([, v]) => v.at === 'player').map(([k]) => k),
      spawn: (tpl, where) => {
        const def = (quest.items || []).find(i => i.id === String(tpl) && !i.of);
        if (!def) throw new Error(`spawn: no item class ${tpl}`);
        st.items ??= {};
        if (Object.values(st.items).filter(v => v.tpl).length >= COPY_LIMIT) throw new Error(`more than ${COPY_LIMIT} item copies`);
        st.copySeq = (st.copySeq || 0) + 1; // own counter: st.seq counts the events (sync)
        const id = `${def.id}#${st.copySeq}`;
        st.items[id] = {at: 'nowhere', props: structuredClone(def.props || {}), tpl: def.id};
        const w = where === undefined || where === null ? 'player' : String(where);
        if (w === 'player') moveItem(id, 'player');
        else if (w !== 'nowhere') {
          if (!spotOf(quest, w)) throw new Error(`spawn: no step ${w}`);
          moveItem(id, `step:${w}`);
        }
        return id;
      },
      destroy: item => {
        const id = String(item);
        const v = itemOf(id);
        if (!v.tpl) throw new Error(`destroy: ${id} is not a copy (use take for declared items)`);
        moveItem(id, 'nowhere');
        delete st.items[id];
      },
      templateOf: item => { const v = itemOf(item); return v.tpl || String(item); },
      // queries to the world (owner 2026-12-06, П1): what lies where, what a thing has — lists for the loops
      itemsIn: where => { const w = String(where ?? ''); const at = w === 'player' || w === 'nowhere' ? w : `step:${w}`;
        return itemIds(quest, st).filter(id => st.items[id]?.at === at); },
      itemsOf: cls => itemIds(quest, st).filter(id => st.items[id]?.tpl === String(cls)),
      propNames: obj => Object.keys(propsOf(obj)),
      zones: () => (quest.zones || []).map(z => z.id),
      characters: () => (quest.characters || []).map(c => c.id),
      // П3 (owner 2026-12-06): the scenario's own events — one part tells, the others listen (broadcast / Godot signals)
      // «По сценарию» (owner 2026-12-08, D-037): the scenario completes a task's objective, as Wherigo's Task.Complete,
      // Skyrim's SetObjectiveCompleted — only an active task with this check; the other checks still count as set
      // «задание открыто?» (owner 2026-12-08, D-040): the guard of a collect objective — as Skyrim's IsObjectiveDisplayed
      taskOpen: step => Boolean(task(String(step))),
      // «прогресс задания» (D-043): a named objective counter of an open task — up or down, as WoW's «Металлолом 2/3»;
      // a closed task's counter is left as it is (false). All counters reached — «готово к сдаче», reversible: it is
      // not a completion and gives nothing; the hand-in stays the scenario's (§3.2)
      setProgress: (step, label, n, of) => setProgress(step, label, n, of),
      // «текст задания» (scenarist's letter 2026-12-17): the instruction of an OPEN task follows the situation
      // («возьми прибор в руку» → «ориентируйся по сигналу») — Skyrim / WoW quest objectives update their line the same
      // way. Kept for this opening of the task only (a new opening shows the author's text again); '' or null — back
      // to it. The same text again changes nothing; the diary is not written.
      // «результат шага» (scenarist's letter 2026-12-17): the story result in the checklist line — «❌ Тайник 2 (пусто)» —
      // apart from the technical state: an empty cache is still searched, nothing about done / failed / points changes
      setStepResult: (step, icon = '', text = '') => {
        const id = String(step);
        const node = nodeOf(quest, id);
        if (!node || node.type !== 'task') throw new Error(`no task ${id}`);
        st.stepResult ??= {};
        const ic = String(icon ?? '').slice(0, 8), tx = String(text ?? '').slice(0, 60);
        if (!ic && !tx) delete st.stepResult[id]; else st.stepResult[id] = {icon: ic, text: tx};
        return true;
      },
      setTaskText: (step, text) => {
        const id = String(step);
        if (!task(id)) throw new Error(`task ${id} is not active`);
        st.taskText ??= {};
        if (text === null || text === undefined || String(text) === '') { delete st.taskText[id]; return true; }
        st.taskText[id] = {text: String(text).slice(0, 2000), since: st.active[id].since};
        return true;
      },
      completeTask: step => {
        const id = String(step);
        const node = task(id);
        if (!node) throw new Error(`task ${id} is not active`);
        if (!checksOf(node).some(c => c.kind === 'script')) throw new Error(`task ${id} has no «по сценарию» check`);
        const a = st.active[id];
        if (a.checks.script === 'ok') return false;
        a.checks.script = 'ok';
        note({type: 'checked', node: id, kind: 'script'});
        progress(id);
        return true;
      },
      // mini-games (D-024): one at a time; the puzzle follows from the game's luck (the same in the lab and a replay)
      // the second argument: a kind of puzzle («net») or a mini-game of the quest's list by id (D-050) — its kind,
      // difficulty, title, rules and colours; a third argument overrides the difficulty for this call only
      minigame: (name, kind, params = '', opts = null) => {
        const n = String(name ?? '').trim().slice(0, MINIGAME_LIMITS.name);
        if (!n) throw new Error('minigame: no name');
        const preset = MINIGAMES[String(kind)] ? null : presetOf(quest, kind);
        const k = preset ? preset.kind : String(kind);
        if (!MINIGAMES[k]) throw new Error(`minigame: no such kind or mini-game ${kind}`);
        if (st.mini) throw new Error(`minigame: «${st.mini.name}» is still open`);
        // D-062: the zone(s) the puzzle belongs to — named, or where the player stands now; none → nothing to leave
        const rule = leaveRule(preset, opts);
        const over = lookOverride(opts); // D-050 доп.: this launch's colours / title / rules over the card
        let guard = null;
        if (rule) {
          const named = opts && typeof opts === 'object' && opts.zone != null ? [].concat(opts.zone).map(String) : null;
          for (const z of named || []) if (!zoneDef(quest, z)) throw new Error(`minigame: no zone ${z}`);
          const zones = named || Object.entries(st.zones || {}).filter(([, z]) => z.inside && !z.off).map(([id]) => id);
          if (zones.length) guard = {...rule, zones};
        }
        st.mini = {name: n, kind: k, params: cleanParams(k, params || preset?.params), seed: String(Math.floor(seededRandom(st) * 1e9)),
          ...(preset ? {look: preset.id} : {}), ...(over ? {over} : {}), ...(guard ? {guard} : {})};
        // the look it opened with (field report / lab journal: which card, size, colours — D-050)
        const look = lookOf(quest, st.mini.look, st.mini.over);
        note({type: 'minigame-started', node: n, look: {kind: k, params: st.mini.params, title: look.title || null, colours: look.colours || null}});
      },
      stopMinigame: name => {
        if (!st.mini || (name != null && String(name) !== st.mini.name)) return false;
        const n = st.mini.name;
        delete st.mini;
        note({type: 'minigame-ended', node: n, value: 'stopped'});
        return true;
      },
      minigameOpen: () => st.mini?.name ?? null,
      // D-079: inHand() — the thing in hand (or null); inHand(thing or class) — is it in hand
      inHand: x => (x === undefined || x === null ? handItem(st) : handIs(quest, st, x)),
      signal: (name, data = null) => { const n = String(name ?? '').trim(); if (!n) throw new Error('signal: no name');
        note({type: 'signal', node: n.slice(0, 40), value: data === undefined ? null : data}); },
      // who plays: the name typed at the entrance (in the lab — the virtual player's name) and the team
      playerName: () => st.me?.name || st.player,
      playerTeam: () => st.me?.team ?? null,
      // the lab's journal (as print / console.log): what the scenario wants to see while it runs
      log: value => { note({type: 'log', message: typeof value === 'string' ? value.slice(0, 300) : JSON.stringify(value ?? null)?.slice(0, 300) ?? 'null'}); },
      // by kind, as in games (owner 2026-12-06, crafting): «сколько шестерёнок у игрока», «забрать 3 шестерёнки» — any of them
      countOf: cls => classThings(cls).length,
      takeOf: (cls, n = 1) => {
        const want = Math.max(0, Math.floor(Number(n) || 0));
        const list = classThings(cls);
        if (list.length < want) return false; // all or nothing: a recipe never eats half of its components
        for (const id of list.slice(0, want)) {
          moveItem(id, 'nowhere');
          if (id.includes('#')) delete st.items[id]; // a copy is used up; a declared instance only leaves the backpack
        }
        return true;
      },
      itemTitle: item => { itemOf(item); return itemDef(quest, st, item)?.title || String(item); },
      // the instance's own title / icon / description; empty → back to the template's
      setItemTitle: (item, text) => { setOwn(item, 'title', text, LIMITS.title); },
      setItemIcon: (item, icon) => { setOwn(item, 'icon', icon, 16); },
      setItemText: (item, text) => { setOwn(item, 'text', text, LIMITS.text); },
      // a hidden thing is not drawn on the map: the player finds it only nearby (search spots, loot; Wherigo Item.Visible)
      setItemHidden: (item, hidden) => { itemOf(item).hidden = Boolean(hidden); },
      itemIcon: item => { itemOf(item); return itemDef(quest, st, item)?.icon || '📦'; },
      itemText: item => { itemOf(item); return itemDef(quest, st, item)?.text || ''; },
      prop: (obj, name) => propsOf(obj)[String(name)] ?? null,
      setProp: (obj, name, value) => { propsOf(obj)[String(name)] = value ?? null; },
      ask: (id, text, options, values, o) => {
        if (st.ended) return;
        const key = String(id ?? '').trim();
        if (!key || key.length > ASK_LIMITS.id) throw new Error('ask: name the question');
        const opts = Array.isArray(options) ? options.map(o => String(o ?? '').slice(0, ASK_LIMITS.option)) : [];
        if (!opts.length || opts.length > ASK_LIMITS.options) throw new Error(`ask ${key}: 1…${ASK_LIMITS.options} options`);
        let vals;
        if (values !== undefined && values !== null) {
          if (!Array.isArray(values) || values.length !== opts.length) throw new Error(`ask ${key}: as many values as options`);
          if (!values.every(v => v === null || ['string', 'number', 'boolean'].includes(typeof v))) throw new Error(`ask ${key}: values are text, numbers or yes/no`);
          vals = values;
        }
        // D-056: who asks — {from: 'npc1'} names the character, {from: null} keeps it neutral («Ваш ответ?»);
        // without «from» a handler of a character's button speaks for that character
        let from = speaker;
        if (o && typeof o === 'object' && 'from' in o) {
          from = o.from === null || o.from === undefined ? null : String(o.from);
          if (from !== null && !characterOf(quest, from)) throw new Error(`ask ${key}: no character ${from}`);
        }
        // D-077 (field tests 1–2): a question asked at a place belongs to it — asked in a zone's entry handler or by a
        // character's button, it is withdrawn when the player walks away (as an interaction prompt or a conversation in
        // RPGs); {near: 'zone7' | 'npc1'} names the place, {near: null} keeps it open anywhere
        let near = source.startsWith('zone:') ? {zone: source.slice(5)} : speaker ? {char: speaker} : null;
        // only while he is there (a zone's exit handler asks a player already outside: nothing to walk away from)
        if (near && !(near.zone ? st.zones?.[near.zone]?.inside : st.chars?.[near.char]?.inside)) near = null;
        if (o && typeof o === 'object' && 'near' in o) {
          const n = o.near === null || o.near === undefined ? null : String(o.near);
          near = n === null ? null : zoneDef(quest, n) ? {zone: n} : characterOf(quest, n) ? {char: n} : null;
          if (n !== null && !near) throw new Error(`ask ${key}: no zone or character ${n}`);
        }
        // owner 2026-12-14: the word on the map bar's button — the action at this place («Обыскать», «Осмотреть»;
        // a context prompt as «Press E to Search»); none → «Ответить»
        const button = o && typeof o === 'object' && o.button != null ? String(o.button).trim().slice(0, 24) : '';
        const emphasis = o && typeof o === 'object' && o.emphasis != null ? String(o.emphasis) : '';
        if (emphasis && !EMPHASIS.includes(emphasis)) throw new Error(`ask ${key}: emphasis is one of ${EMPHASIS.join(', ')}`);
        const tag = o && typeof o === 'object' && o.tag != null ? String(o.tag).trim().slice(0, 24) : '';
        st.asks ??= {};
        st.asks[key] = {text: String(text ?? '').slice(0, ASK_LIMITS.text), options: opts, ...(vals ? {values: vals} : {}), ...(from ? {from} : {}), ...(near ? {near} : {}), ...(button ? {button} : {}), ...(emphasis && emphasis !== 'normal' ? {emphasis} : {}), ...(tag ? {tag} : {}), at};
        // the diary keeps a question once (field test 2): asked again after the player walked away and came back, the
        // same unanswered question is not written a second time
        const said = String(text ?? '').slice(0, ASK_LIMITS.text);
        const lastOfIt = [...(st.diary || [])].reverse().find(d => d.ask === key);
        if (said && !(lastOfIt?.kind === 'ask' && lastOfIt.text === said)) diary('ask', null, said, {ask: key});
        note({type: 'asked', node: key});
      },
      endGame: text => { endGame(text); },
      // Free Play 2б: activities from blocks — start (once, unless «можно повторять»), end as done / failed, state
      startActivity: id => startActivity(activityId(id)),
      finishActivity: id => endActivity(activityId(id), 'done'),
      failActivity: id => endActivity(activityId(id), 'failed'),
      activityState: id => st.acts?.[activityId(id)]?.state ?? 'idle',
      // «Панель игрока» (stage 4): show / hide an indicator, change its colour or maximum — values it reads itself
      showIndicator: id => { hudOver(id).shown = true; },
      hideIndicator: id => { hudOver(id).shown = false; },
      indicatorColor: (id, color) => { if (!/^#[0-9a-fA-F]{6}$/.test(String(color))) throw new Error(`indicatorColor: a colour like #e03131, not «${color}»`); hudOver(id).color = String(color); },
      indicatorMax: (id, n) => { if (!(Number(n) > 0)) throw new Error('indicatorMax: a number above 0'); hudOver(id).max = Number(n); },
      activityPoints: id => st.acts?.[activityId(id)]?.points ?? 0,
      // seconds: running — since its start; ended — how long it took; not started — 0
      activityTime: id => { const a = st.acts?.[activityId(id)]; return a ? Math.round(((a.state === 'running' ? at : a.at) - a.since) / 1000) : 0; },
      unask: id => { if (st.asks) delete st.asks[String(id)]; },
      // «сообщение на экране» (scenario department 2026-12-02; Wherigo MessageBox): seconds > 0 — for that long,
      // otherwise until OK. The same name replaces the earlier one; a queue of at most 10; the diary unless diary: false.
      // an interface sound on the phone (Kenney Interface Sounds): the engine only says which one
      // navigation to a goal: a zone, a task, a character or a thing lying somewhere (owner 2026-12-06)
      navigate: (target, mode = 'arrow', marker = 'none') => {
        const t = String(target ?? '');
        if (!NAV_MODES.includes(String(mode))) throw new Error(`navigate: mode ${mode}`);
        if (!NAV_MARKERS.includes(String(marker))) throw new Error(`navigate: marker ${marker}`);
        if (!isGoal(quest, st, t)) throw new Error(`navigate: no place ${t}`);
        st.nav = {target: t, mode: String(mode), marker: String(marker), last: null, trend: null};
        // D-115: a search area of sectors — fixed when the navigation starts (the place may move later: the search does not)
        if (marker === 'cells') {
          const place = goalPlace(quest, st, t);
          if (!place) throw new Error(`navigate: ${t} has no place for sectors`);
          const sc = sectorCover(place, `${st.seed}|${t}`);
          st.nav.cells = sc.cells; st.nav.aim = sc.centre;
          st.nav.inArea = st.pos ? sectorDistance(sc.cells, st.pos) === 0 : false;
        }
        const d = st.nav.cells ? (st.pos ? distanceM(st.pos, st.nav.aim) : null) : goalDistance(goalPlace(quest, st, t), st.pos);
        if (d !== null) st.nav.last = d;
      },
      navOff: () => { delete st.nav; },
      // a course (owner 2027-01-02, a legend of orienteering): the bar shows the leg — its bearing (or none: «по словам»),
      // its length and its words — and the phone's own heading; where the goal is stays unsaid (Garmin «Sight 'N Go»)
      course: (label, bearing = null, lengthM = 0, text = '') => {
        const b = bearing === null || bearing === undefined || bearing === '' ? null : Number(bearing);
        if (b !== null && !(Number.isFinite(b) && b >= 0 && b < 360)) throw new Error(`course: bearing ${bearing} is not 0…359`);
        const of = Number(lengthM);
        if (!(Number.isFinite(of) && of >= 0 && of <= 5000)) throw new Error(`course: length ${lengthM} is not 0…5000 m`);
        st.course = {label: String(label ?? '').slice(0, 40), bearing: b === null ? null : Math.round(b), of: Math.round(of), text: String(text ?? '').slice(0, 120), walked: 0,
          ...(st.pos ? {last: {lat: st.pos.lat, lon: st.pos.lon}} : {})};
      },
      courseOff: () => { delete st.course; },
      // team (stage 5a): whom the player sees on the map, may the team put pings
      showMates: mode => { if (!MATES_MODES.includes(String(mode))) throw new Error(`showMates: ${mode}`); (st.party ??= {}).mates = String(mode); },
      allowPings: on => { (st.party ??= {}).pings = Boolean(on); },
      distanceTo: target => { const t = String(target ?? ''); if (!isGoal(quest, st, t)) throw new Error(`distanceTo: no place ${t}`);
        const d = goalDistance(goalPlace(quest, st, t), st.pos); return d === null ? null : Math.round(d); },
      // start the dialogue of a character (from a block or the code); the player need not be near
      talk: char => { const c = characterOf(quest, String(char)); if (!c?.dialog) throw new Error(`${char} has no dialogue`); if (!talksLater.includes(String(char))) talksLater.push(String(char)); },
      // a scenarist's own error (owner 2026-12-07): «нет цены у товара» stops the talk / handler with this text
      error: message => { throw new Error(String(message ?? 'error').slice(0, 200)); },
      // the story state and the lock of a zone (D-049): kept when the player walks out; a hidden zone stays hidden
      setZoneState: (zone, state) => {
        const id = String(zone ?? '');
        if (!zoneDef(quest, id)) throw new Error(`no zone ${zone}`);
        if (!ZONE_STATES.includes(String(state))) throw new Error(`setZoneState ${id}: ${ZONE_STATES.join(' / ')}`);
        st.zones ??= {};
        const was = st.zones[id]?.story || 'new';
        st.zones[id] = {...(st.zones[id] || {inside: false, goodSince: null}), story: String(state)};
        // D-078 доп. (owner 13:33): a zone with a state table — the scenario's setCommand lasts until the zone changes
        // state; the new state's table decides, a special case is set again after setZoneState
        if (was !== String(state) && zoneDef(quest, id).states && st.cmds) {
          for (const k of Object.keys(st.cmds)) if (k.startsWith(`${id}>`)) delete st.cmds[k];
        }
      },
      zoneState: zone => { const id = String(zone ?? ''); if (!zoneDef(quest, id)) throw new Error(`no zone ${zone}`); return st.zones?.[id]?.story || 'new'; },
      lockZone: zone => { const id = String(zone ?? ''); if (!zoneDef(quest, id)) throw new Error(`no zone ${zone}`); st.zones ??= {}; st.zones[id] = {...(st.zones[id] || {inside: false, goodSince: null}), locked: true}; },
      unlockZone: zone => { const id = String(zone ?? ''); if (!zoneDef(quest, id)) throw new Error(`no zone ${zone}`); st.zones ??= {}; st.zones[id] = {...(st.zones[id] || {inside: false, goodSince: null}), locked: false}; },
      zoneLocked: zone => { const id = String(zone ?? ''); if (!zoneDef(quest, id)) throw new Error(`no zone ${zone}`); return Boolean(st.zones?.[id]?.locked); },
      sound: name => { if (!SOUNDS.includes(String(name))) throw new Error(`no sound ${name}`); note({type: 'sound', node: String(name)}); },
      popup: (name, text, opts = {}) => {
        if (st.ended) return;
        const key = String(name ?? '').trim();
        if (!key || key.length > 40) throw new Error('popup: name the message');
        const o = opts && typeof opts === 'object' ? opts : {};
        const sec = Number(o.seconds) || 0;
        if (sec < 0 || sec > 3600) throw new Error(`popup ${key}: 0…3600 seconds`);
        const m = {name: key, text: String(text ?? '').slice(0, POPUP_LIMITS.text), at,
          ...(o.title ? {title: String(o.title).slice(0, 80)} : {}), ...(o.icon ? {icon: String(o.icon).slice(0, 8)} : {}),
          ...(sec > 0 ? {until: at + Math.round(sec * 1000)} : {})};
        // the insight (scenario rule 15.12): the next action apart from the story text — the window shows it after the
        // text, the diary (newest first) before it, like the current objective above the entry in a quest journal
        const ins = typeof o.insight === 'string' ? {text: o.insight} : o.insight && typeof o.insight === 'object' ? o.insight : null;
        // owner 2026-12-31 (D-112): «показать на карте» — the message carries a place; its button opens the map on it
        if (o.map !== undefined && o.map !== null && o.map !== '') {
          const w = String(o.map);
          if (!(quest.zones || []).some(z => z.id === w) && !characterOf(quest, w)) throw new Error(`popup ${key}: map — no zone or character «${w}»`);
          m.map = w;
        }
        if (ins && String(ins.text ?? '').trim()) m.insight = {text: String(ins.text).slice(0, POPUP_LIMITS.text), ...(ins.title ? {title: String(ins.title).slice(0, 40)} : {})};
        st.popups = [...(st.popups || []).filter(x => x.name !== key), m].slice(-POPUP_LIMITS.queue);
        if (o.diary !== false) diary('message', null, m.title ? `${m.title}: ${m.text}` : m.text, m.insight ? {insight: m.insight} : {});
        note({type: 'popup', node: key});
      },
      closePopup: name => { if (st.popups) st.popups = st.popups.filter(m => m.name !== String(name)); },
      // K4 characters and commands
      show: c => { charOf(c).shown = true; },
      hide: c => { charOf(c).shown = false; },
      moveTo: (c, where) => {
        const w = String(where);
        const zw = (quest.zones || []).find(z => z.id === w);
        const place = nodeOf(quest, w)?.place || (zw ? zonePlace(quest, st, zw) : null);
        if (!Number.isFinite(place?.lat)) throw new Error(`moveTo: no place ${where}`);
        const ch = charOf(c);
        ch.place = structuredClone(place); ch.inside = false; ch.goodSince = null;
      },
      isNear: o => {
        const id = String(o);
        if (characterOf(quest, id)) return Boolean(charShown(quest, st, id) && st.chars?.[id]?.inside);
        itemOf(id);
        return itemNear(quest, st, id);
      },
      enableCommand: (o, c) => { checkCommand(o, c); (st.cmds ??= {})[`${o}>${c}`] = true; },
      disableCommand: (o, c) => { checkCommand(o, c); (st.cmds ??= {})[`${o}>${c}`] = false; },
      // D-078 (owner 14.12): three states of a button — hidden / shown unavailable with a reason / available. Unavailable,
      // it stays grey with the reason next to it («Взломать · нужен декодер»): the player sees the action exists and what
      // it lacks (disabled actions with a reason, as RPG menus do); {enabled: true} makes it available and drops the reason
      setCommand: (o, c, opts) => {
        checkCommand(o, c);
        if (!opts || typeof opts !== 'object') throw new Error('setCommand: options {enabled, reason} or {hidden: true}');
        const k = `${o}>${c}`;
        if (opts.hidden === true) (st.cmds ??= {})[k] = false;
        else if (opts.enabled === true) (st.cmds ??= {})[k] = true;
        else if (opts.enabled === false) (st.cmds ??= {})[k] = {why: String(opts.reason ?? '').trim().slice(0, COMMAND_REASON_LIMIT)};
        else throw new Error('setCommand: say enabled: true / false or hidden: true');
      },
      // K3 zones and time
      // «уровни» on one ground (owner 2026-12-06): a zone switched off never fires; on again → the next fix decides
      // D-055: the invitation (badge on «Сейчас», tappable map spot) of a zone or a character, on / off by the scenario
      enableInvite: o => { inviteTarget(quest, o); (st.invites ??= {})[String(o)] = true; },
      disableInvite: o => { inviteTarget(quest, o); (st.invites ??= {})[String(o)] = false; },
      enableZone: zone => { zoneOf(zone).off = false; },
      disableZone: zone => { Object.assign(zoneOf(zone), {off: true, inside: false, goodSince: null}); },
      // owner 2026-12-14 (field test 3): the zone's name for the player («Тайник «Кварц»» instead of «Зона 15»);
      // zoneTitle(zone) with no text returns the editor's title
      zoneTitle: (zone, title) => { const z = zoneOf(zone); const v = String(title ?? '').trim().slice(0, 80); if (v) z.title = v; else delete z.title; },
      showZone: zone => { zoneOf(zone).shown = true; },
      hideZone: zone => { zoneOf(zone).shown = false; },
      // Туман войны (stage 3): on / off, open it around a place, how well a place is known
      // D-065: the scenario restricts the player's map for a while; lifted → the player's own choice comes back
      mapOff: (text, key) => {
        const k = key == null ? source : String(key).slice(0, 60);
        ((st.map ??= {}).off ??= {})[k] = String(text ?? '').trim().slice(0, MAP_LIMITS.text);
      },
      mapOn: key => {
        const k = key == null ? source : String(key).slice(0, 60);
        if (st.map?.off) { delete st.map.off[k]; if (!Object.keys(st.map.off).length) delete st.map.off; }
      },
      mapBasemaps: list => {
        if (list == null) { if (st.map) delete st.map.basemaps; return; }
        const ids = (Array.isArray(list) ? list : [list]).map(String);
        for (const id of ids) if (!BASEMAPS.includes(id)) throw new Error(`mapBasemaps: no base map ${id} (${BASEMAPS.join(', ')})`);
        const allowed = allowedBasemaps(quest).allowed;
        const both = ids.filter(id => allowed.includes(id));
        if (!both.length) throw new Error(`mapBasemaps: none of ${ids.join(', ')} is allowed by the quest settings (${allowed.join(', ')})`);
        (st.map ??= {}).basemaps = both;
      },
      // D-067: a dot on a player's tab until he opens it (and one glow) — «look here», the player switches himself
      tabHint: (tab, style) => {
        const k = String(tab ?? '');
        if (!HINT_TABS.includes(k)) throw new Error(`tabHint: no tab ${k} (${HINT_TABS.join(', ')})`);
        const st2 = hintStyle(style);
        if (!st2) throw new Error(`tabHint: no style ${style} (${HINT_STYLES.join(', ')} / обычно, срочно, тихо)`);
        (st.tabHints ??= {})[k] = {style: st2, at}; // at: a hint set again (a new run, a reset) is a new one for the screen
      },
      trailOff: () => { (st.map ??= {}).trail = false; },
      trailOn: () => { if (st.map) delete st.map.trail; },
      mapButtonOff: k => { mapButton(k); ((st.map ??= {}).buttons ??= {})[String(k)] = false; },
      mapButtonOn: k => { mapButton(k); if (st.map?.buttons) { delete st.map.buttons[String(k)]; if (!Object.keys(st.map.buttons).length) delete st.map.buttons; } },
      fogOn: () => { st.fog ??= newFog(); st.fog.on = true; if (st.pos) fogVisit(st.fog, st.pos); },
      fogOff: () => { if (st.fog) st.fog.on = false; },
      fogReveal: where => { st.fog ??= newFog(); fogReveal(st.fog, placeOf(where)); },
      fogKnown: where => ['unknown', 'inferred', 'seen', 'explored'][fogRankAt(st.fog, placeOf(where))],
      inZone: zone => {
        if (!(quest.zones || []).some(z => z.id === String(zone))) throw new Error(`no zone ${zone}`);
        return Boolean(st.zones?.[String(zone)]?.inside);
      },
      timer: (name, seconds) => {
        if (st.ended) return;
        const key = String(name ?? '').trim();
        const sec = Number(seconds);
        if (!key || key.length > 40) throw new Error('timer: name it');
        if (!Number.isFinite(sec) || sec < 0 || sec > LIMITS.timerSeconds) throw new Error(`timer ${key}: 0…${LIMITS.timerSeconds} seconds`);
        st.timers ??= {};
        if (!(key in st.timers) && Object.keys(st.timers).length >= LIMITS.timers) throw new Error(`more than ${LIMITS.timers} timers`);
        st.timers[key] = at + Math.round(sec * 1000);
      },
      stopTimer: name => { if (st.timers) delete st.timers[String(name)]; },
      timeLeft: name => { const t = st.timers?.[String(name)]; return Number.isFinite(t) ? Math.max(0, Math.ceil((t - at) / 1000)) : null; },
      random: () => seededRandom(st),
      now: () => at,
    };
    function checkCommand(o, c) {
      // a button of a character, a thing or a zone (D-049: a zone is an object with buttons too)
      const zone = zoneDef(quest, String(o));
      const obj = characterOf(quest, String(o)) || itemDef(quest, st, String(o)) || zone;
      if (!obj) throw new Error(`no character, item or zone ${o}`);
      if ((String(c) !== TAKE || zone) && !obj.commands?.some(x => x.id === String(c))) throw new Error(`${o} has no command ${c}`);
    }
    return api;
  }

  // --- the scenario script (docs/SCENARIO_LANGUAGE.md): handlers for what just happened ---------------------------
  function scriptStep() {
    const TYPES = new Set(Object.values(SCRIPT_EVENTS));
    let seen = 0;
    const fresh = () => {
      const out = [];
      for (; seen < notes.length; seen++) {
        const n = notes[seen];
        if (!TYPES.has(n.type)) continue;
        // a thing answers to the handlers of its class too: «gear1>use» → «mech>use», onGet(gear1) → onGet(mech)
        const step = n.node ?? null;
        const [obj, cmd] = String(step ?? '').split('>');
        const cls = step !== null ? st.items?.[obj]?.tpl : null;
        out.push({type: n.type, step, ...(cls ? {alias: cmd !== undefined ? `${cls}>${cmd}` : cls} : {}),
          ...('value' in n ? {arg: n.value} : {}), ...('subject' in n ? {arg2: n.subject} : {})});
      }
      return out;
    };
    const triggers = [...(event?.type === 'start' && st.startedAt === at ? [{type: 'start', step: null}] : []), ...fresh()];
    const api = gameApi();
    const memory = {load: () => st.mem ?? {}, save: m => { if (Object.keys(m).length) st.mem = m; else delete st.mem; }};
    // the scenario's reaction to this event is one transaction (D-034): an error — nothing of it stays
    const react = list => {
      const tx = begin();
      // D-056: a handler of a character's button speaks for that character (ask() without «from» names it)
      const onRun = t => {
        const o = t.type === 'command' ? String(t.step ?? '').split('>')[0] : '';
        speaker = o && characterOf(quest, o) ? o : null;
        // D-065: a handler of a zone's entry / exit restricts the map in that zone's name (overlapping zones stack)
        source = (t.type === 'zone-in' || t.type === 'zone-out') && t.step ? `zone:${t.step}` : 'script';
      };
      const r = runScript(quest.script.code, api, list, {more: fresh, memory, onRun});
      speaker = null; source = 'script';
      if (r.error) {
        rollback(tx);
        seen = Math.min(seen, notes.length);
        note({type: 'script-error', reason: r.error.code, message: r.error.message});
        seen = notes.length; // the error itself is not a trigger
      }
    };
    react(triggers);
    // talk(char) of the handlers: the dialogue opens now — its functions see the memory the handlers just saved
    for (let n = 0; talksLater.length && n < 5; n++) {
      startTalk(talksLater.shift());
      react(fresh());
    }
  }
}

// --- K2+ item copies (scenario department 2026-12-02): a declared item is also a template; spawn() makes a copy with
// its own id «template#n», own properties and place; destroy() removes a copy. Everything that takes an item id works
// with a copy; the template gives its title, icon, buttons. ---------------------------------------------------------
export const COPY_LIMIT = 500;
// A thing = its template (the class: «Механические детали») + what this one changed (the instance: «Шестерёнка»).
// The instance keeps only its differences — title, icon, description (and its props); the rest comes from the
// template, as items work in Minecraft, Diablo, RPG Maker (owner 2026-12-06).
/**
 * The world still plays (QA 2026-12-09): started and not ended. A finish of an activity is the player's result for the
 * rating (`finished`), not the end of the world — only `ended` (a finish «ends», «завершить игру», the organizer) is.
 * Every client feeds GPS and the clock while this holds.
 */
export function isPlaying(st) {
  return Boolean(st?.startedAt) && !st?.ended;
}

export function itemDef(quest, st, id) {
  const s = String(id);
  const v = st?.items?.[s];
  const decl = (quest.items || []).find(i => i.id === s);
  const cls = (quest.items || []).find(i => !i.of && i.id === (decl?.of ?? (decl ? null : v?.tpl)));
  // a class itself, or the class with what the studio set for this instance (title / icon / text)
  const base = decl && !decl.of ? decl : cls ? {...cls, id: s, ...(decl?.title ? {title: decl.title} : {}), ...(decl?.icon ? {icon: decl.icon} : {}), ...(decl?.text ? {text: decl.text} : {}),
    ...(typeof decl?.hidden === 'boolean' ? {hidden: decl.hidden} : {})} : null;
  if (!base || !v || (v.title === undefined && v.icon === undefined && v.text === undefined && v.hidden === undefined)) return base;
  return {...base, ...(v.title !== undefined ? {title: v.title} : {}), ...(v.icon !== undefined ? {icon: v.icon} : {}), ...(v.text !== undefined ? {text: v.text} : {}),
    ...(v.hidden !== undefined ? {hidden: v.hidden} : {})};
}
/** Declared items, then the live copies, in the order they were made. */
export function itemIds(quest, st) {
  const placed = (quest.items || []).filter(i => i.of && st?.items?.[i.id]).map(i => i.id);
  return [...placed, ...Object.keys(st?.items || {}).filter(k => !placed.includes(k))];
}

// --- K4: characters and commands (Wherigo Character / Commands), shared by the engine, the view and the robot ------
/** The built-in command of an item lying at a step's place: «Взять» (owner 2026-11-30); a scenario may switch it off. */
export const TAKE = 'take';
/** How a mini-game of the quest's list looks to the player (D-050): its title, rules and colours. */
function lookOf(quest, id, over = null) {
  const m = id ? presetOf(quest, id) : null;
  const base = m ? {title: m.title, rules: m.rules || '', colours: m.colours || null} : {title: null, rules: '', colours: null};
  if (!over) return base;
  // D-050 доп.: what the launch named wins, the rest stays as the card has it
  const colours = over.colours ? {...(base.colours || {}), ...over.colours} : base.colours;
  return {title: over.title ?? base.title, rules: over.rules ?? base.rules, colours};
}
export const ZONE_ALERT_SOUND = 'maximize_004';
/** The story state of a zone (D-049): not explored / being explored / explored — independent of the player being inside. */
export const ZONE_STATES = Object.freeze(['new', 'active', 'done']);
const zoneDef = (quest, id) => (quest.zones || []).find(z => z.id === id) || null;
/** A zone's place now: moved by «другое место» (D-110) or its own. */
export const zonePlace = (quest, st, z) => st.zones?.[z.id]?.place || z.place;
const zoneShown = (quest, st, id) => st.zones?.[id]?.shown ?? Boolean(zoneDef(quest, id)?.visible);
/** A goal of navigation: a zone, a step, a character, or a thing lying at a place (its place now; null if carried). */
export function isGoal(quest, st, id) {
  return (quest.zones || []).some(z => z.id === id) || Boolean(nodeOf(quest, id)?.place) || Boolean(characterOf(quest, id)) || Boolean(st.items?.[id]);
}
export function goalPlace(quest, st, id) {
  const z = (quest.zones || []).find(x => x.id === id);
  if (z) return zonePlace(quest, st, z);
  const n = nodeOf(quest, id);
  if (n?.place) return n.place;
  if (characterOf(quest, id)) return charPlace(quest, st, id);
  const at = st.items?.[id]?.at;
  if (typeof at === 'string' && at.startsWith('step:')) return spotOf(quest, at.slice(5)) || null;
  return null;
}
function navView(quest, st) {
  const n = st.nav;
  if (!n || st.ended) return null;
  const place = goalPlace(quest, st, n.target);
  // the zone's story name (zoneTitle) — the same as on the map and in the cards (owner's demo run 2026-12-30: «Объект 31»)
  const zone = (quest.zones || []).find(z => z.id === n.target);
  const title = (zone ? st.zones?.[zone.id]?.title ?? zone.title : null) || (nodeOf(quest, n.target)?.title ? storyText(quest, st, nodeOf(quest, n.target).title) : '') || characterOf(quest, n.target)?.title
    || itemDef(quest, st, n.target)?.title || n.target;
  const d = goalDistance(place, st.pos);
  // D-115: the arrow and the metres lead to the sectors' centre, never to the goal itself
  const c = n.cells ? n.aim : place ? centreOf(place) : null;
  const zd = zoneDef(quest, n.target);
  const other = Boolean(zd && (zd.alternates || []).length > (st.zones?.[zd.id]?.moved ?? 0) && !st.zones?.[zd.id]?.inside);
  const sectors = n.cells ? {cells: n.cells, words: sectorWords(n.cells), inside: Boolean(n.inArea), left: Boolean(n.left),
    edge: st.pos ? Math.round(sectorDistance(n.cells, st.pos)) : null} : null;
  if (sectors) {
    const toAim = st.pos ? Math.round(distanceM(st.pos, n.aim)) : null;
    return {target: n.target, title, mode: n.mode, distance: sectors.inside ? null : toAim, level: sectors.inside && d !== null ? navLevel(d) : null, trend: n.trend ?? null,
      bearing: n.mode === 'arrow' && !sectors.inside && st.pos ? Math.round(bearingDeg(st.pos, n.aim)) : null, marker: null, sectors, other};
  }
  return {target: n.target, title, mode: n.mode, other, distance: d === null ? null : Math.round(d), level: d === null ? null : navLevel(d), trend: n.trend ?? null,
    bearing: n.mode === 'arrow' && c && st.pos ? Math.round(bearingDeg(st.pos, c)) : null,
    marker: !c || n.marker === 'none' ? null : n.marker === 'exact' ? {exact: true, lat: c.lat, lon: c.lon} : {exact: false, ...areaMarker(place, `${st.seed}|${n.target}`)}};
}
export const characterOf = (quest, id) => (quest.characters || []).find(c => c.id === String(id)) || null;
export const charPlace = (quest, st, id) => st.chars?.[id]?.place || characterOf(quest, id)?.place;
export const charShown = (quest, st, id) => st.chars?.[id]?.shown ?? (characterOf(quest, id)?.visible !== false);
/** The rule of a zone's state table for a button (D-078 доп. 13:33): 'on' / 'hidden' / {off: reason}, or undefined. */
function stateRule(quest, st, obj, cmd) {
  const z = zoneDef(quest, obj);
  return z?.states?.[st.zones?.[obj]?.story || 'new']?.cmds?.[cmd];
}
export function commandOn(quest, st, obj, cmd) {
  const v = st.cmds?.[`${obj}>${cmd}`];
  if (v !== undefined) return v === true;
  const r = stateRule(quest, st, obj, cmd);
  if (r !== undefined) return r === 'on' || (typeof r === 'object' && r?.hand !== undefined && handIs(quest, st, r.hand));
  if (cmd === TAKE) return itemDef(quest, st, obj)?.take !== false;
  const o = characterOf(quest, obj) || itemDef(quest, st, obj) || zoneDef(quest, obj);
  return o?.commands?.find(c => c.id === cmd)?.on !== false;
}
/** A button shown unavailable (D-078): its reason ('' — none given), or null — hidden or available. The scenario's own
 *  setCommand wins over the zone's state table (explicit over default); the table — over the button's default. */
export function commandReason(quest, st, obj, cmd) {
  const v = st.cmds?.[`${obj}>${cmd}`];
  if (v !== undefined) return v && typeof v === 'object' ? String(v.why ?? '') : null;
  const r = stateRule(quest, st, obj, cmd);
  if (r && typeof r === 'object' && r.hand !== undefined && handIs(quest, st, r.hand)) return null; // D-079: «нужно в руке» — and it is
  return r && typeof r === 'object' ? String(r.off ?? '') : null;
}

// --- D-079: the hand (paper doll, one working slot) and a sensor in it — universal: the scenarist names what it senses ---
/** The thing in the player's hand: its id while it is still in the backpack, else null. */
export function handItem(st) {
  const id = st?.hand;
  return id && st.items?.[id]?.at === 'player' ? id : null;
}
/** Is this thing — or a thing of this class — in hand? */
export function handIs(quest, st, x) {
  const id = handItem(st);
  if (!id || x == null) return false;
  return id === String(x) || st.items[id]?.tpl === String(x) || (quest.items || []).find(i => i.id === id)?.of === String(x);
}
const classOfThing = (quest, st, id) => (quest.items || []).find(i => !i.of && i.id === (st.items?.[id]?.tpl ?? (quest.items || []).find(i => i.id === id)?.of ?? id)) || null;
/** Where a thing is worn (class property «wear»), or null. */
export function wearOf(quest, st, id) { return classOfThing(quest, st, id)?.wear ?? null; }
/**
 * The reading of the sensor in hand (D-079): {item, title, icon, label, sound, value 0…100 | null (no fresh GPS), near}.
 * The strength by distance to the nearest enabled zone with the sensor's tag — 100 inside, 0 at the range, on a
 * logarithmic scale like a receiver's S-meter in decibels (D-085): slow far away, fast near, so the last metres still
 * move the needle (the former smoothstep was flat near the target). Hidden zones are sensed too (that is the point),
 * switched-off ones are not.
 */
export const SENSOR_FRESH_MS = 15000;
/** The near-field metres of the scale: about GPS precision — finer steps would only show GPS noise. */
export const SENSOR_NEAR_M = 10;
/** Signal 0…100 at distance d (m) from the edge for a sensor of this range (m): log-distance, 100 at 0, 0 at range. */
export const sensorStrength = (d, range) => d >= range ? 0
  : Math.round(100 * (1 - Math.log1p(Math.max(0, d) / SENSOR_NEAR_M) / Math.log1p(range / SENSOR_NEAR_M)));
export function sensorReading(quest, st, now) {
  const id = handItem(st);
  const cls = id ? classOfThing(quest, st, id) : null;
  const s = cls?.sensor;
  if (!s) return null;
  const def = itemDef(quest, st, id) || {};
  const base = {item: id, title: def.title || cls.title || id, icon: def.icon || cls.icon || '📟', label: s.label || '', sound: s.sound || 'click'};
  const fix = st.pos;
  const fresh = fix && Number.isFinite(fix.at) && Number.isFinite(now) && now - fix.at <= SENSOR_FRESH_MS;
  if (!fresh) return {...base, value: null, near: null};
  let best = null;
  for (const z of quest.zones || []) {
    if (z.sense !== s.tag || st.zones?.[z.id]?.off) continue;
    const zp = zonePlace(quest, st, z);
    const d = st.zones?.[z.id]?.inside ? 0 : Math.max(0, zoneDistance(zp, fix) - zoneRadius(zp));
    if (best === null || d < best.d) best = {d, id: z.id, title: z.title};
  }
  if (!best) return {...base, value: 0, near: null};
  return {...base, value: sensorStrength(best.d, s.range), near: best.id, nearTitle: st.zones?.[best.id]?.title ?? best.title ?? best.id, distM: Math.round(best.d)};
}
/** A course counts the walked metres from sure fixes (±25 m) that moved at least 3 m. */
export const COURSE_ACC_M = 25, COURSE_STEP_M = 3;
/** The longest reason of an unavailable button: one short line next to the button. */
export const COMMAND_REASON_LIMIT = 60;
/** The place a thing can lie at: a step's place or a zone (Free Play). */
export const spotOf = (quest, id) => { const n = nodeOf(quest, id); return n ? n.place || {} : (quest.zones || []).find(z => z.id === id)?.place || null; };
/** An item lying at a step's place, with the player inside that place (by the last GPS fix). */
export function itemNear(quest, st, id) {
  const at = st.items?.[id]?.at;
  if (!at?.startsWith('step:') || !st.pos) return false;
  const place = spotOf(quest, at.slice(5));
  return Number.isFinite(place?.lat) && zoneDistance(place, st.pos) <= zoneRadius(place);
}
const titled = (quest, st, id) => {
  const c = characterOf(quest, id);
  const i = !c && itemDef(quest, st, id);
  return {id, title: (c || i)?.title || id, icon: (c || i)?.icon || (c ? '🧑' : '📦')};
};
/** What a command «с чем» can be used with: 'item' — the backpack, 'near' — characters and things around, 'any' — both. */
export function targetsOf(quest, st, obj, kind) {
  const bag = itemIds(quest, st).filter(id => st.items?.[id]?.at === 'player');
  const near = [...(quest.characters || []).filter(c => charShown(quest, st, c.id) && st.chars?.[c.id]?.inside).map(c => c.id),
    ...itemIds(quest, st).filter(id => itemNear(quest, st, id))];
  const ids = kind === 'item' ? bag : kind === 'near' ? near : [...near, ...bag];
  return [...new Set(ids)].filter(id => id !== obj).map(id => titled(quest, st, id));
}
/** A zone's card in «Сейчас» (D-049), with its state table (D-078 доп.): the game and the editor's preview draw this one. */
export function zoneCard(quest, st, z) {
  const story = st.zones?.[z.id]?.story || 'new';
  const own = z.states?.[story];
  return {id: z.id, kind: 'zone', title: st.zones?.[z.id]?.title ?? (z.title || z.id), icon: z.icon || '📍', text: own?.text ?? z.text ?? '', state: story,
    ...(own?.label ? {stateLabel: own.label} : {}), invite: inviteOn(quest, st, z.id),
    locked: Boolean(st.zones?.[z.id]?.locked), commands: commandsView(quest, st, z.id, z.commands)};
}
function commandsView(quest, st, obj, list) {
  return (list || []).filter(c => commandOn(quest, st, obj, c.id) || commandReason(quest, st, obj, c.id) !== null).map(c => {
    const off = commandReason(quest, st, obj, c.id);
    return {id: c.id, title: c.title, with: c.with || null, targets: c.with && off === null ? targetsOf(quest, st, obj, c.with) : [], ...(off !== null ? {off} : {})};
  });
}

/** Everything the player screen needs ("Что сейчас"), derived from the state — never stored. */
/** The button of a choice option: its own title (the Node-RED output label), else the target step's title, else its id. */
export function optionTitle(quest, choice, option) {
  return choice?.optionTitles?.[option] || nodeOf(quest, option)?.title || option;
}

function itemsWhere(quest, st, test) {
  return itemIds(quest, st).filter(id => test(st.items?.[id]?.at ?? 'nowhere')).map(id => {
    const it = itemDef(quest, st, id) || {};
    return {id, title: it.title || id, icon: it.icon || '📦', ...(it.text ? {text: it.text} : {}), props: st.items[id].props, at: st.items[id].at, ...(st.items[id].tpl ? {template: st.items[id].tpl} : {})};
  });
}

// The better of two runs of an activity: «выполнена» beats the rest, then more points, then less time.
function rank(r) { return r ? [r.state === 'done' ? 1 : 0, r.points ?? 0, -(r.ms ?? Infinity)] : [-1, 0, 0]; }
function better(a, b) { const x = rank(a), y = rank(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? a : b; return a; }
const ACT_RUNS = 50, ACT_LOG = 200; // runs kept per activity; check points / score lines per run
// shown: never above the goal (WoW shows 3/3 with 5 in the bags); n — the real count, for the logic and «готово»
const progressView = (st, id) => Object.entries(st.progress?.[id] || {}).map(([label, l]) => ({label, n: l.n, of: l.of, shown: Math.min(l.n, l.of)}));
const progressReady = (st, id) => { const l = Object.values(st.progress?.[id] || {}); return l.length > 0 && l.every(x => x.n >= x.of); };
function bestOf(s) {
  const runs = (s.history || []).map(r => ({state: r.state, points: r.points ?? 0, ms: r.ms ?? null}));
  return runs.length ? runs.reduce(better) : null;
}

// D-055: may this zone / character invite the player (badge on «Сейчас», tappable map spot)? The scenario's command
// wins over the editor's flag; a hidden one never invites (it is not on the map, not in «Сейчас»).
function inviteTarget(quest, id) {
  const k = String(id);
  const def = (quest.zones || []).find(z => z.id === k) || characterOf(quest, k);
  if (!def) throw new Error(`no zone or character ${id}`);
  return def;
}
function inviteOn(quest, st, id) {
  const def = (quest.zones || []).find(z => z.id === id) || characterOf(quest, id);
  return st.invites?.[id] ?? (def?.invite !== false);
}

const MAP_LIMITS = Object.freeze({text: 200});
const MAP_BUTTON_IDS = ['me', 'fit', 'zoom', 'scale', 'edge'];
function mapButton(k) { if (!MAP_BUTTON_IDS.includes(String(k))) throw new Error(`mapButton: ${k} is not one of ${MAP_BUTTON_IDS.join(', ')}`); }

/**
 * Text tokens of task and activity texts (scenarist's letter 2026-12-16, owner: one story name everywhere): {zone:ID} —
 * the zone's current name (zoneTitle), {var:NAME} — a variable. Resolved when shown, so the name has one source and
 * survives a reload — as Skyrim's quest text aliases «<Alias=Location>». Unknown tokens stay as written.
 */
/** setTaskText()'s line for this opening of the task, or null. */
function taskTextOf(st, id, active) {
  const o = st.taskText?.[id];
  return o && active && o.since === active.since ? o.text : null;
}

export function storyText(quest, st, text) {
  if (typeof text !== 'string' || !text.includes('{')) return text ?? '';
  return text.replace(/\{(zone|var):([^{}\s]+)\}/g, (all, kind, id) => {
    if (kind === 'zone') { const z = (quest.zones || []).find(x => x.id === id); return z ? String(st.zones?.[id]?.title ?? z.title ?? id) : all; }
    return st.vars && Object.hasOwn(st.vars, id) ? String(st.vars[id]) : all;
  });
}

export function viewOf(quest, st) {
  quest = upgraded(quest);
  const settings = settingsOf(quest);
  const items = [];
  for (const [id, a] of Object.entries(st.active)) {
    const node = nodeOf(quest, id);
    if (!node) continue;
    if (a.type === 'task') {
      items.push({
        id, kind: 'task', title: storyText(quest, st, node.title || ''), text: storyText(quest, st, taskTextOf(st, id, a) ?? node.text ?? ''), show: node.show?.mode || 'text', place: node.place,
        checks: checksOf(node).map(c => ({kind: c.kind, state: a.checks[c.kind] || null, confirm: c.confirm})),
        need: need(node), inside: a.inside, distance: a.distance, attempts: a.attempts,
        since: a.since, progress: progressView(st, id), ready: progressReady(st, id),
        // D-057: its activity (the tracker groups and orders goals: main ones first)
        activity: node.activity || null, main: Boolean((quest.activities || []).find(x => x.id === node.activity)?.main),
      });
    } else if (a.type === 'choice') {
      items.push({id, kind: 'choice', title: storyText(quest, st, node.title || ''), text: storyText(quest, st, node.text || ''),
        options: a.left.map(o => ({id: o, title: optionTitle(quest, node, o)}))});
    } else if (a.type === 'parallel') {
      const target = node.need === 'all' || node.need === undefined ? (node.tasks || []).length : Number(node.need);
      items.push({id, kind: 'parallel', title: storyText(quest, st, node.title || ''), text: storyText(quest, st, node.text || ''), count: a.count, target});
    }
  }
  return {
    started: Boolean(st.startedAt), finished: st.finished ? {...st.finished, text: nodeOf(quest, st.finished.node)?.text || ''} : null,
    ended: st.ended ? {...st.ended} : null,
    // Free Play stage 4: «Панель игрока» — indicators with their values now
    me: st.me ? {name: st.me.name || ''} : null,
    hud: st.ended ? [] : [...hudView(quest, st, {distanceTo: id => { const d = goalDistance(goalPlace(quest, st, id), st.pos); return d === null ? null : Math.round(d); }}),
      // D-079: the plaque of the sensor in hand — on the same «Панель игрока» (one HUD mechanism)
      ...(() => { const r = sensorReading(quest, st, st.lastAt); return r ? [{id: 'hand-sensor', title: r.label ? `${r.title} · ${r.label}` : r.title, icon: r.icon, show: 'percent', value: r.value}] : []; })()],
    // D-079: the thing in hand and the sensor's reading (the screen clicks by it, the device view draws it)
    hand: st.ended ? null : (() => { const id = handItem(st); if (!id) return null; const d = itemDef(quest, st, id) || {}; return {id, title: d.title || id, icon: d.icon || '📦'}; })(),
    sensor: st.ended ? null : sensorReading(quest, st, st.lastAt),
    // Free Play stage 2: every activity and how it stands (idle = not started yet)
    activities: (quest.activities || []).map(a => {
      const s = st.acts?.[a.id] || {};
      return {id: a.id, title: storyText(quest, st, a.title || a.id), state: s.state || 'idle', since: s.since ?? null, at: s.at ?? null,
        text: s.node ? nodeOf(quest, s.node)?.text || '' : '', points: s.points ?? 0, runs: s.runs ?? 0,
        limit: a.timeLimit > 0 ? a.timeLimit : null, until: a.timeLimit > 0 && s.state === 'running' ? s.since + a.timeLimit * 1000 : null,
        best: bestOf(s), repeat: Boolean(a.repeat), reason: s.reason ?? null,
        // the card of the quest log (D-043): who gave it, what it pays, may it be abandoned and what that costs
        customer: a.customer ? (quest.characters || []).find(c => c.id === a.customer)?.title || a.customer : '',
        reward: a.reward || '', abandon: Boolean(a.abandon), abandonText: a.abandonText || '',
        // its own history (the quest log card): the diary entries of its steps and of itself, newest first
        story: (st.diary || []).filter(d => d.activity === a.id || (d.node && nodeOf(quest, d.node)?.activity === a.id)).slice(-30).reverse()
          .map(d => ({at: d.at, kind: d.kind, text: d.text || '', title: d.title || storyText(quest, st, nodeOf(quest, d.node)?.title || ''), ...(d.result ? {result: d.result} : {})})),
        tasks: quest.nodes.filter(n => n.type === 'task' && n.activity === a.id && (st.active[n.id] || st.done[n.id] || st.progress?.[n.id]))
          .map(n => ({id: n.id, title: storyText(quest, st, n.title || ''), text: storyText(quest, st, taskTextOf(st, n.id, st.active[n.id]) ?? n.text ?? ''), result: st.stepResult?.[n.id] || null, open: Boolean(st.active[n.id]), done: st.done[n.id] ? (st.done[n.id].failed ? 'failed' : 'ok') : null,
            progress: progressView(st, n.id), ready: progressReady(st, n.id)})),
        kp: s.kp || [], log: s.log || [], history: s.history || []};
    }),
    // D-065: the scenario's restrictions of the player's map (null — none)
    map: st.map ? {off: st.map.off ? Object.values(st.map.off)[0] || ' ' : null, basemaps: st.map.basemaps ?? null,
      trail: st.map.trail !== false, buttons: st.map.buttons ?? {}} : null,
    tabHints: Object.keys(st.tabHints || {}), // D-067: tabs the scenario points at (a dot until opened)
    tabHintStyles: Object.fromEntries(Object.entries(st.tabHints || {}).map(([k, v]) => [k, hintStyle(typeof v === 'object' ? v.style : v === true ? null : v) || 'normal'])),
    tabHintIds: Object.entries(st.tabHints || {}).map(([k, v]) => `${k}@${v?.at ?? 0}`), // which hint it is (the screen's breath)
    focusPref: st.focus ?? null, // D-057: the goal the player pinned (if still open — player/goals.js decides)
    items, points: (settings.scoring || 'none') === 'none' && !(quest.activities || []).some(a => a.scoring && a.scoring !== 'none') ? null : st.points, startedAt: st.startedAt,
    waiting: Object.keys(st.waiting).length > 0 && !items.length && !Object.keys(st.asks || {}).length,
    // K4: characters on the map (shown), and what is near the player with its buttons
    chars: (quest.characters || []).filter(c => charShown(quest, st, c.id)).map(c => ({id: c.id, title: c.title, icon: c.icon || '🧑',
      place: charPlace(quest, st, c.id), near: Boolean(st.chars?.[c.id]?.inside),
      act: Boolean(c.dialog || c.commands?.length), invite: inviteOn(quest, st, c.id), radiusM: charPlace(quest, st, c.id)?.radiusM ?? null})),
    near: st.ended ? [] : [
      ...(quest.characters || []).filter(c => charShown(quest, st, c.id) && st.chars?.[c.id]?.inside)
        .map(c => ({id: c.id, kind: 'char', title: c.title, icon: c.icon || '🧑', text: c.text || '', invite: inviteOn(quest, st, c.id),
          commands: [...(c.dialog ? [{id: TALK, title: null, with: null, targets: []}] : []), ...commandsView(quest, st, c.id, c.commands).filter(x => !(c.dialog && x.id === TALK))]})),
      // zones as objects (D-049): a card while the player is inside a shown, switched-on zone that has a card or buttons
      ...(quest.zones || []).filter(z => (z.text || z.commands?.length || z.states) && st.zones?.[z.id]?.inside && !st.zones[z.id].off && zoneShown(quest, st, z.id))
        .map(z => zoneCard(quest, st, z)),
      ...itemIds(quest, st).filter(id => itemNear(quest, st, id)).map(id => ({id, def: itemDef(quest, st, id) || {}}))
        .map(({id, def: i}) => ({id, kind: 'item', title: i.title || id, icon: i.icon || '📦', text: '', invite: true,
          commands: commandOn(quest, st, id, TAKE) ? [{id: TAKE, title: null, with: null, targets: []}]
            : commandReason(quest, st, id, TAKE) !== null ? [{id: TAKE, title: null, with: null, targets: [], off: commandReason(quest, st, id, TAKE)}] : []})),
    ],
    // K3: zones the player sees on the map (the organizer chose «видна игроку»)
    zones: (quest.zones || []).filter(z => st.zones?.[z.id]?.shown ?? z.visible).map(z => ({id: z.id, title: st.zones?.[z.id]?.title ?? z.title, place: zonePlace(quest, st, z), inside: Boolean(st.zones?.[z.id]?.inside),
      state: st.zones?.[z.id]?.story || 'new', locked: Boolean(st.zones?.[z.id]?.locked), icon: z.icon || '',
      card: Boolean(z.text || z.commands?.length), off: Boolean(st.zones?.[z.id]?.off), invite: inviteOn(quest, st, z.id)})),
    nav: navView(quest, st),
    course: st.course && !st.ended ? {label: st.course.label, bearing: st.course.bearing, of: st.course.of, text: st.course.text, walked: Math.round(st.course.walked || 0)} : null,
    // team (stage 5a): the scenario's choice — whom to show, may the team ping
    party: {mates: st.party?.mates ?? 'team', pings: st.party?.pings ?? true},
    // an Ink dialogue on the screen: the character, its lines, the player's answers (or «Закончить»)
    mapAsk: st.mapAsk && !st.ended ? st.mapAsk.id : null,
    talk: st.ended || !st.talk ? null : (() => { const c = characterOf(quest, st.talk.char) || {};
      return {char: st.talk.char, title: c.title || st.talk.char, icon: c.icon || '🧑', lines: st.talk.lines, choices: st.talk.choices, ended: st.talk.ended}; })(),
    // «сообщение на экране»: the queue, oldest first (the screen shows the first one)
    // a mini-game over the screen (D-024): the page of its library shows it, the screen reports the end
    mini: st.ended || !st.mini ? null : {name: st.mini.name, kind: st.mini.kind, params: st.mini.params, seed: st.mini.seed, save: st.mini.save ?? null,
      away: st.mini.away ? {until: st.mini.away.until, text: st.mini.guard?.text || ''} : null, // D-062
      ...lookOf(quest, st.mini.look, st.mini.over)},
    dismissed: st.dismissed || [],
    popups: st.ended ? [] : (st.popups || []).map(m => ({name: m.name, text: m.text, title: m.title || '', icon: m.icon || '', ...(m.insight ? {insight: m.insight} : {}), ...(m.map ? {map: m.map} : {}), timed: Number.isFinite(m.until), until: m.until ?? null, ...(m.kind ? {kind: m.kind, customer: m.customer || ''} : {})})),
    // «вопрос игроку с вариантами»: open questions, oldest first
    asks: Object.entries(st.ended ? {} : st.asks || {}).sort(([, a], [, b]) => (a.at ?? 0) - (b.at ?? 0))
      .map(([id, q]) => { const c = q.from ? characterOf(quest, q.from) : null;
        // D-077: a question of a zone is headed by the place's name (as a character's by his name, D-056)
        const z = !c && q.near?.zone ? zoneDef(quest, q.near.zone) : null;
        return {id, text: q.text, options: q.options, from: c ? {id: c.id, title: c.title || c.id, icon: c.icon || '🧑'} : null, ...(q.button ? {button: q.button} : {}),
          emphasis: q.emphasis || 'normal', ...(q.tag ? {tag: q.tag} : {}),
          ...(z ? {place: {id: z.id, title: st.zones?.[z.id]?.title ?? z.title ?? z.id}} : {})}; }),
    // K2: the backpack and the things lying at steps' places (for the phone's «Рюкзак» tab and map)
    bag: itemsWhere(quest, st, at => at === 'player').map(i => ({...i, commands: st.ended ? [] : commandsView(quest, st, i.id, itemDef(quest, st, i.id)?.commands),
      ...(wearOf(quest, st, i.id) ? {wear: wearOf(quest, st, i.id)} : {}), ...(handItem(st) === i.id ? {inHand: true} : {})})),
    onMap: itemsWhere(quest, st, at => at.startsWith('step:')).filter(i => !itemDef(quest, st, i.id)?.hidden)
      .map(i => ({...i, place: spotOf(quest, i.at.slice(5))})).filter(i => Number.isFinite(i.place?.lat)),
  };
}

// Quest format v2 — the engine's language (owner decisions 2026-11-01 / 2026-11-18 / 2026-11-19,
// docs/SCENARIO_FORMAT_V2.md). Owner 2026-11-19: while the game is being built, older formats are not supported.
// Pure module: no DOM, no network. Used by the constructor, the validator, the game and the tests alike.
//
// validateQuest(quest) never throws: it returns {ok, issues}. Each issue is {level, code, node?, params?};
// the text a person reads lives in the locale under `issue.<code>` (never in code).

export const FORMAT = 'quest-game/scenario';
export const FORMAT_VERSION = 2; // v2 approved 2026-11-19 (docs/SCENARIO_FORMAT_V2.md)

export const STATUSES = Object.freeze(['draft', 'active', 'disabled']);
export const NODE_TYPES = Object.freeze(['task', 'choice', 'parallel', 'gather', 'message', 'finish']);
// What the engine of this version can play. The format names more; those are reported as "not supported yet".
import {isLogic, checkLogic} from '../engine/logic.js';
import {compileDialog, DIALOG_LIMIT} from '../engine/dialog.js';
import {scriptFunctions} from '../engine/script.js';
import {isShape, pointCount} from '../engine/shape.js';
import {checkHud} from '../engine/hud.js';
import {MINIGAMES, MINIGAME_COLOURS, isHexColour, cleanParams, leaveRule} from '../engine/minigames.js';
import {BASEMAPS} from '../map/basemaps.js';

export const SUPPORTED = Object.freeze({
  place: ['circle', 'object'], // object = an object of the Broker map, counted by its contour (Э2)
  show: ['text', 'map-point', 'distance'],
  checks: ['gps', 'code', 'qr', 'answer', 'script'],
  scoring: ['none', 'fixed'], // Free Play (owner 2026-12-06): «с нормой времени» removed — time bonuses are blocks
  mode: ['event', 'self'],
  fog: ['off', 'on'], // Free Play stage 3: the fog of war from the start (blocks switch it any time)
  random: ['player', 'run'], // D-053: one stream per player (as before) or a new one per playthrough
  check: ['off', 'button', 'auto'], // Free Play: the robot check — off / on «▶ Играть» (default) / after every change
  launch: ['auto', 'block'], // Free Play stage 2: an activity starts with the game or by the block «начать активность»
  result: ['done', 'failed'], // a finish of an activity: «выполнена» / «провалена»
});
export const DEFAULTS = Object.freeze({radiusM: 30, playerRadiusM: 30, exitBufferPct: 15, button: 'Отметиться'});
export const RADIUS_PRESETS = Object.freeze([15, 30, 50]);
export const LIMITS = Object.freeze({
  title: 120, text: 2000, button: 40, nodes: 200, participants: 500,
  radiusMin: 1, radiusMax: 1000, radiusGpsWarn: 10, playerRadiusMax: 200, exitBufferMax: 100,
  checks: 6, answers: 20, answer: 200, contact: 200, points: 10000, attempts: 99, vars: 50, names: 500, labels: 200, shapePoints: 2000, items: 200, itemProps: 30, zones: 100, timers: 20, timerSeconds: 86400, characters: 100, commands: 10, command: 40, activities: 50, minigames: 50,
});

// Participant codes: 6 symbols without look-alikes (no 0/O, 1/I/L), owner decision 2026-11-01.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/; // step/var ids; camelCase allowed (docs use endGood)

export function isCode(value) {
  return typeof value === 'string' && CODE_RE.test(value);
}

// Normalizes what a player types: case, spaces, dashes. Does not "fix" look-alikes on purpose.
export function normalizeCode(value) {
  return String(value ?? '').toUpperCase().replace(/[\s-]/g, '');
}

// Unbiased random codes, unique among themselves and against `existing`.
export function generateCodes(count, existing = [], randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  if (!Number.isInteger(count) || count < 1 || count > LIMITS.participants) throw new RangeError('count');
  const taken = new Set(existing);
  const out = [];
  const limit = 256 - (256 % CODE_ALPHABET.length); // reject bytes that would bias the alphabet
  while (out.length < count) {
    let code = '';
    while (code.length < CODE_LENGTH) {
      for (const byte of randomBytes(16)) {
        if (byte < limit) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
        if (code.length === CODE_LENGTH) break;
      }
    }
    if (!taken.has(code)) { taken.add(code); out.push(code); }
  }
  return out;
}

// a task added without a point has no place (D-042): no stub to fill — «Место: нет / на карте / зона» in the panel
export function newTask(id, {lat, lon} = {}) {
  const point = Number.isFinite(lat) && Number.isFinite(lon);
  return {
    id, type: 'task', title: '', text: '', revision: 1,
    ...(point ? {place: {kind: 'circle', lat, lon, radiusM: DEFAULTS.radiusM, playerRadiusM: DEFAULTS.playerRadiusM, exitBufferPct: DEFAULTS.exitBufferPct}} : {}),
    show: {mode: point ? 'map-point' : 'text'},
    checks: {need: 'all', list: point ? [{kind: 'gps', confirm: DEFAULTS.button}] : []}, // no point — the scenarist chooses how it counts
  };
}

export function newQuest(id, title = '') {
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, id, title, status: 'draft',
    settings: {scoring: 'none', mode: 'event', contact: '', random: 'run'}, vars: [], // D-053: new quests — a new draw per playthrough
    // Free Play (owner 2026-12-05): a new quest is an empty world — no start, no tasks, no finish
    participants: [],
    nodes: [],
    edges: [],
  };
}

/** A playable copy of a quest of the current format, or null (other formats are not read — owner 2026-11-19). */
export function toV2(quest) {
  return quest?.format === FORMAT && quest.formatVersion === FORMAT_VERSION ? upgrade(structuredClone(quest)) : null;
}

// Free Play stage 2 (owner 2026-12-05): the one line of tasks (`start`) became the first activity. A quest saved
// before that opens as a world with one activity — no other old shapes are kept alive.
export const MAIN_ACTIVITY = 'main';
function upgrade(q) {
  if (q.start === undefined) return q;
  if (!Array.isArray(q.activities) && Array.isArray(q.nodes)) {
    q.activities = q.start ? [{id: MAIN_ACTIVITY, title: 'Основная', start: q.start}] : [];
    if (q.start) for (const n of q.nodes) if (n && typeof n === 'object') n.activity ??= MAIN_ACTIVITY;
  }
  delete q.start;
  return q;
}

// The place of a task may be a reference to a zone (D-042): {kind: 'zone', zone: id} — one source of truth, as quest
// aliases of Skyrim's Creation Kit or an objective pointing at a trigger volume in Unreal. The scenario keeps the
// reference; what plays gets it resolved when the quest is loaded (the zone's geometry, plus `zone` — whose it is).
// A reference to a missing zone stays unresolved: the build reports it, the game shows no place.
const refersZone = quest => Array.isArray(quest?.nodes) && quest.nodes.some(n => n?.place?.kind === 'zone');
function link(q) {
  for (const n of q.nodes || []) {
    if (n?.place?.kind !== 'zone') continue;
    const z = (q.zones || []).find(x => x?.id === n.place.zone);
    if (z?.place) n.place = {...structuredClone(z.place), zone: z.id};
  }
  return q;
}
/** The quest as it plays: the old line upgraded to an activity, zone references resolved; cached — paid once. */
const upgradedCache = new WeakMap();
export function upgraded(quest) {
  if (!quest || typeof quest !== 'object' || (quest.start === undefined && !refersZone(quest))) return quest;
  if (!upgradedCache.has(quest)) upgradedCache.set(quest, link(upgrade(structuredClone(quest))));
  return upgradedCache.get(quest);
}



// ---------------------------------------------------------------------------------------------------------------
// Validation

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const DURATION_RE = /^\d+(\.\d+)?\s*(s|m|h)$/;
const CONDITION_KEYS = ['all', 'any', 'not', 'check', 'answer', 'flag', 'counter', 'time', 'idle', 'near', 'review', 'teamSize', 'script'];
const PLAYABLE_CONDITIONS = ['all', 'any', 'not', 'check', 'answer', 'flag', 'counter', 'time', 'idle', 'near'];

export function validateQuest(input) {
  const issues = [];
  const err = (code, node, params) => issues.push(clean({level: 'error', code, node, params}));
  const warn = (code, node, params) => issues.push(clean({level: 'warning', code, node, params}));

  if (!isObj(input)) { err('quest.not-object'); return result(issues); }
  if (input.format !== FORMAT) { err('quest.format'); return result(issues); }
  if (input.formatVersion !== FORMAT_VERSION) {
    err('quest.format-version', undefined, {found: input.formatVersion, expected: FORMAT_VERSION});
    return result(issues);
  }
  const quest = toV2(input);
  if (!isText(quest.title, LIMITS.title)) err('quest.title');
  if (!STATUSES.includes(quest.status)) err('quest.status');
  checkSettings(quest, err, warn);

  // The scenario script (docs/SCENARIO_LANGUAGE.md): JavaScript for the sandbox + its Blockly blocks. Syntax is
  // checked by the editor and the lab (public/engine/script.js inspectScript); here — the shape.
  if (quest.script !== undefined && (!isObj(quest.script) || typeof quest.script.code !== 'string' || quest.script.code.length > 50000
    || (quest.script.blocks !== undefined && !isObj(quest.script.blocks)) || (quest.script.mode !== undefined && quest.script.mode !== 'code')
    || Object.keys(quest.script).some(k => !['code', 'blocks', 'mode'].includes(k)))) err('quest.script'); // the same keys as firestore.rules
  // Player names of map objects and map labels (owner 2026-11-22, drawn in Node-RED): shown on the player's map (Э3).
  if (quest.names !== undefined && (!Array.isArray(quest.names) || quest.names.length > LIMITS.names
    || quest.names.some(n => !isObj(n) || !/^(node|way|relation)\/\d+$/.test(String(n.osm)) || !isText(n.name, LIMITS.title)))) err('quest.names');
  if (quest.labels !== undefined && (!Array.isArray(quest.labels) || quest.labels.length > LIMITS.labels
    || quest.labels.some(l => !isObj(l) || !num(l.lat, -90, 90) || !num(l.lon, -180, 180) || !isText(l.text, LIMITS.title)))) err('quest.labels');
  checkItems(quest, err);
  checkZones(quest, err);
  checkMinigames(quest, err);
  checkCharacters(quest, err);
  checkHud(quest, (code, params) => err(code, undefined, params)); // «Панель игрока» (Free Play stage 4)

  // Participants
  if (!Array.isArray(quest.participants)) err('quest.participants');
  else {
    if (quest.participants.length > LIMITS.participants) err('participants.too-many', undefined, {max: LIMITS.participants});
    const seen = new Set();
    for (const p of quest.participants) {
      if (!isObj(p) || !isCode(p.code)) { err('participants.code', undefined, {code: String(p?.code ?? '')}); continue; }
      if (seen.has(p.code)) err('participants.duplicate', undefined, {code: p.code});
      seen.add(p.code);
    }
    if (quest.status === 'active' && quest.participants.length === 0) warn('participants.none');
  }

  // Variables (flags and counters)
  const vars = new Set();
  if (quest.vars !== undefined && !Array.isArray(quest.vars)) err('quest.vars');
  for (const v of Array.isArray(quest.vars) ? quest.vars : []) {
    // K1 (docs/SCENARIO_LANGUAGE.md): number, text, bool, list; flag (= text) and counter (= number) stay
    if (!isObj(v) || typeof v.id !== 'string' || !ID_RE.test(v.id) || !VAR_KINDS.includes(v.kind)) { err('var.bad', undefined, {id: String(v?.id ?? '')}); continue; }
    if (v.initial !== undefined && v.initial !== null && !initialFits(v)) err('var.initial', undefined, {id: v.id});
    vars.add(v.id);
  }

  // Nodes
  const nodes = new Map();
  if (!Array.isArray(quest.nodes)) { err('quest.nodes'); return result(issues); } // Free Play: an empty world has none
  if (quest.nodes.length > LIMITS.nodes) err('quest.nodes-too-many', undefined, {max: LIMITS.nodes});
  for (const node of quest.nodes) {
    if (!isObj(node) || typeof node.id !== 'string' || !ID_RE.test(node.id)) { err('node.id', undefined, {id: String(node?.id ?? '')}); continue; }
    if (nodes.has(node.id)) { err('node.duplicate', node.id); continue; }
    nodes.set(node.id, node);
    if (!NODE_TYPES.includes(node.type)) { err('node.type', node.id, {type: String(node.type)}); continue; }
    if (node.type === 'task') checkTask(node, quest, err, warn);
    if (node.type === 'finish' && !isText(node.text, LIMITS.text)) err('finish.text', node.id);
    if (node.type === 'finish' && node.ends !== undefined && typeof node.ends !== 'boolean') err('finish.text', node.id);
    if (node.type === 'finish' && node.result !== undefined && !SUPPORTED.result.includes(node.result)) err('finish.result', node.id);
    if (node.type === 'message' && !isText(node.text, LIMITS.text)) err('message.text', node.id);
    if (node.type === 'gather') err('gather.unsupported', node.id);
  }
  for (const node of nodes.values()) {
    if (node.type === 'choice') {
      if (!Array.isArray(node.options) || node.options.length < 2) err('choice.options', node.id);
      else for (const o of node.options) if (!nodes.has(o)) err('choice.unknown-option', node.id, {to: String(o)});
      if (node.optionTitles !== undefined && (!isObj(node.optionTitles)
        || Object.entries(node.optionTitles).some(([k, v]) => !node.options?.includes(k) || !isText(v, LIMITS.title)))) err('choice.option-titles', node.id);
    }
    if (node.type === 'parallel') {
      const list = Array.isArray(node.tasks) ? node.tasks : [];
      if (list.length < 2 || list.some(t => nodes.get(t)?.type !== 'task')) err('parallel.tasks', node.id);
      if (node.need !== undefined && node.need !== 'all' && !(Number.isInteger(node.need) && node.need >= 1 && node.need <= list.length)) err('parallel.need', node.id);
    }
  }
  // Free Play (owner 2026-12-05): a world may have no activities, no tasks and no finish — that is normal, not an error
  const acts = checkActivities(quest, nodes, err, warn);

  // Edges: an exit with a condition is a branch; exits are tried in order, a plain exit is the fallback.
  const out = new Map([...nodes.keys()].map(id => [id, []]));
  const plainExits = new Map([...nodes.keys()].map(id => [id, 0]));
  if (!Array.isArray(quest.edges)) err('quest.edges');
  else for (const edge of quest.edges) {
    if (!isObj(edge) || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      err('edge.unknown-node', undefined, {from: String(edge?.from ?? ''), to: String(edge?.to ?? '')});
      continue;
    }
    if (nodes.get(edge.from).type === 'finish') err('edge.from-finish', edge.from);
    if ((nodes.get(edge.from).activity ?? null) !== (nodes.get(edge.to).activity ?? null)) err('edge.cross-activity', edge.from, {to: edge.to});
    if (edge.when !== undefined) checkCondition(edge.when, edge.from, vars, err);
    else {
      if (plainExits.get(edge.from) > 0 && nodes.get(edge.from).type !== 'choice') err('node.ambiguous-exits', edge.from, {count: plainExits.get(edge.from) + 1});
      plainExits.set(edge.from, plainExits.get(edge.from) + 1);
    }
    for (const key of Object.keys(edge.do?.set || {}).concat(Object.keys(edge.do?.add || {}))) {
      if (!vars.has(key)) err('var.unknown', edge.from, {id: key});
    }
    for (const v of Object.values(edge.do?.set || {}).concat(Object.values(edge.do?.add || {}))) logicIssues(v, edge.from, vars, err);
    out.get(edge.from).push(edge.to);
  }
  // The graph the player can walk: choices lead to their options, a parallel to its tasks, its tasks back to it.
  const inParallel = new Map();
  for (const n of nodes.values()) {
    if (n.type === 'choice') for (const o of n.options || []) if (nodes.has(o) && !out.get(n.id).includes(o)) out.get(n.id).push(o);
    if (n.type === 'parallel') for (const t of n.tasks || []) if (nodes.has(t)) { out.get(n.id).push(t); inParallel.set(t, n.id); }
  }
  for (const [t, par] of inParallel) out.set(t, [par]);
  for (const [id, node] of nodes) {
    if (!NODE_TYPES.includes(node.type) || node.type === 'finish') continue;
    if (out.get(id).length === 0) warn('node.dead-end', id);
  }

  if (Array.isArray(quest.edges)) for (const a of acts) {
    const own = new Map([...nodes].filter(([, n]) => n.activity === a.id));
    if (a.start && own.has(a.start)) checkGraph(a.start, own, out, err, warn);
  }
  return result(issues);
}

// Activities (Free Play stage 2): independent chains in the world, each with its own start and finishes.
function checkActivities(quest, nodes, err, warn) {
  const list = [];
  if (quest.activities === undefined) {
    for (const [id] of nodes) err('node.activity', id, {activity: ''});
    return list;
  }
  if (!Array.isArray(quest.activities) || quest.activities.length > LIMITS.activities) { err('quest.activities', undefined, {max: LIMITS.activities}); return list; }
  const ids = new Set();
  for (const a of quest.activities) {
    const id = String(a?.id ?? '');
    if (!isObj(a) || !ID_RE.test(id) || ids.has(id)) { err('activity.id', undefined, {id}); continue; }
    ids.add(id);
    if (badProps(a.props)) err('item.props', undefined, {id});
    if (!isText(a.title, LIMITS.title)) err('activity.title', undefined, {id});
    if (a.launch !== undefined && !SUPPORTED.launch.includes(a.launch)) err('activity.launch', undefined, {id});
    if (a.timeLimit !== undefined && !(Number.isInteger(a.timeLimit) && a.timeLimit >= 1 && a.timeLimit <= LIMITS.timerSeconds)) err('activity.time-limit', undefined, {id});
    if (a.repeat !== undefined && typeof a.repeat !== 'boolean') err('activity.repeat', undefined, {id});
    // D-057: a main activity stands first in the player's goal tracker
    if (a.main !== undefined && typeof a.main !== 'boolean') err('activity.repeat', undefined, {id});
    if (a.scoring !== undefined && !SUPPORTED.scoring.includes(a.scoring)) err('activity.scoring', undefined, {id});
    // the card of the quest log (D-043): customer, reward, abandon from the card and its warning
    if (a.customer !== undefined && !(quest.characters || []).some(c => c?.id === a.customer)) err('activity.customer', undefined, {id, customer: String(a.customer)});
    if (a.reward !== undefined && !isText(a.reward, LIMITS.title)) err('activity.reward', undefined, {id, max: LIMITS.title});
    if (a.abandon !== undefined && typeof a.abandon !== 'boolean') err('activity.abandon', undefined, {id});
    if (a.abandonText !== undefined && !isText(a.abandonText, LIMITS.button * 4)) err('activity.abandon-text', undefined, {id, max: LIMITS.button * 4});
    if (a.start !== undefined && (nodes.get(a.start)?.activity !== id)) err('activity.start', undefined, {id});
    if (a.start === undefined) warn('activity.empty', undefined, {id, title: a.title || id});
    list.push(a);
  }
  for (const [id, n] of nodes) {
    if (!ids.has(n.activity)) err('node.activity', id, {activity: String(n.activity ?? '')});
  }
  return list;
}

function checkSettings(quest, err, warn) {
  const s = quest.settings ?? {};
  if (!isObj(s)) { err('settings.bad'); return; }
  if (s.scoring !== undefined && !SUPPORTED.scoring.includes(s.scoring)) err('settings.scoring');
  if (s.mode !== undefined && !SUPPORTED.mode.includes(s.mode)) err('settings.mode');
  if (s.check !== undefined && !SUPPORTED.check.includes(s.check)) err('settings.mode');
  if (s.fog !== undefined && !SUPPORTED.fog.includes(s.fog)) err('settings.mode');
  if (s.random !== undefined && !SUPPORTED.random.includes(s.random)) err('settings.mode');
  // D-063: the scenarist's word on the player's map — the base maps allowed, the default one, the trail allowed
  if (s.basemaps !== undefined && (!Array.isArray(s.basemaps) || !s.basemaps.length || s.basemaps.some(b => !BASEMAPS.includes(b)))) err('settings.mode');
  if (s.basemap !== undefined && !BASEMAPS.includes(s.basemap)) err('settings.mode');
  if (s.trail !== undefined && typeof s.trail !== 'boolean') err('settings.mode');
  // D-070: may the player start the quest anew on his phone (on unless the organizer forbids it — competitions)
  if (s.restart !== undefined && typeof s.restart !== 'boolean') err('settings.mode');
  if (s.contact !== undefined && (typeof s.contact !== 'string' || s.contact.length > LIMITS.contact)) err('settings.contact');
  // Owner 2026-11-19: a player in trouble must have a way to reach the organizer — no switching on without it.
  if (!isText(s.contact ?? '', LIMITS.contact)) (quest.status === 'active' ? err : warn)('settings.contact-missing');
}

const VAR_KINDS = ['flag', 'counter', 'number', 'text', 'bool', 'list'];
function initialFits(v) {
  const x = v.initial;
  if (v.kind === 'counter' || v.kind === 'number') return Number.isFinite(x);
  if (v.kind === 'flag' || v.kind === 'text') return typeof x === 'string' && x.length <= 200;
  if (v.kind === 'bool') return typeof x === 'boolean';
  return Array.isArray(x) && x.length <= 200 && JSON.stringify(x).length <= 4000;
}
/** A JsonLogic formula (K1): known operations, declared variables. */
function logicIssues(v, from, vars, err) {
  if (!isLogic(v)) return;
  for (const p of checkLogic(v, vars)) err(p.code === 'var.unknown' ? 'var.unknown' : 'edge.formula-bad', from, {id: String(p.id ?? ''), op: String(p.op ?? '')});
}

function checkCondition(cond, from, vars, err, depth = 0) {
  if (!isObj(cond) || depth > 10) { err('edge.condition-bad', from); return; }
  const key = Object.keys(cond).find(k => CONDITION_KEYS.includes(k));
  if (!key && isLogic(cond)) { logicIssues(cond, from, vars, err); return; } // K1: a JsonLogic formula
  if (!key) { err('edge.condition-bad', from); return; }
  if (!PLAYABLE_CONDITIONS.includes(key)) { err('edge.condition-unsupported', from, {kind: key}); return; }
  if (key === 'all' || key === 'any') {
    if (!Array.isArray(cond[key]) || !cond[key].length) err('edge.condition-bad', from);
    else for (const c of cond[key]) checkCondition(c, from, vars, err, depth + 1);
  }
  if (key === 'not') checkCondition(cond.not, from, vars, err, depth + 1);
  if ((key === 'flag' || key === 'counter') && !vars.has(cond[key])) err('var.unknown', from, {id: String(cond[key])});
  if (key === 'idle' && !DURATION_RE.test(String(cond.idle)) && !Number.isFinite(cond.idle)) err('edge.condition-bad', from);
}

function checkTask(task, quest, err, warn) {
  const id = task.id;
  if (!isText(task.title, LIMITS.title)) err('task.title', id);
  if (!isText(task.text, LIMITS.text)) err('task.text', id);
  if (!Number.isInteger(task.revision) || task.revision < 1) err('task.revision', id);
  if (task.who !== undefined && task.who !== 'each') err('task.who-unsupported', id, {who: String(task.who)});

  const list = Array.isArray(task.checks?.list) ? task.checks.list : null;
  if (!list || list.length === 0) err('checks.none', id);
  else if (list.length > LIMITS.checks) err('checks.too-many', id, {max: LIMITS.checks});
  const kinds = new Set();
  for (const c of list || []) {
    if (!isObj(c) || !SUPPORTED.checks.includes(c.kind)) { err('checks.kind-unsupported', id, {kind: String(c?.kind)}); continue; }
    if (kinds.has(c.kind)) err('checks.duplicate', id, {kind: c.kind});
    kinds.add(c.kind);
    if (c.kind === 'gps' && !isText(c.confirm, LIMITS.button)) err('complete.button', id, {max: LIMITS.button});
    if ((c.kind === 'code' || c.kind === 'qr') && !isText(c.value, LIMITS.answer)) err(`checks.${c.kind}-value`, id);
    if (c.kind === 'answer') {
      const values = Array.isArray(c.values) ? c.values.filter(v => isText(v, LIMITS.answer)) : [];
      if (!values.length) err('checks.answer-values', id);
      if (c.attempts !== undefined && !(Number.isInteger(c.attempts) && c.attempts >= 1 && c.attempts <= LIMITS.attempts)) err('checks.attempts', id, {max: LIMITS.attempts});
    }
  }
  const need = task.checks?.need ?? 'all';
  if (!(need === 'all' || need === 'any' || (Number.isInteger(need) && need >= 1 && need <= (list?.length || 0)))) err('checks.need', id);

  // The place matters when the player must get there (GPS) or sees it (map point, distance).
  const p = task.place;
  const needsPlace = kinds.has('gps') || ['map-point', 'distance'].includes(task.show?.mode);
  if (isObj(p) && p.kind === 'zone') { // a reference (D-042): the zone must exist; its geometry is checked as the zone's
    if (!(quest.zones || []).some(z => z?.id === p.zone)) err('place.zone-missing', id, {zone: String(p.zone ?? '')});
  } else if (needsPlace || p !== undefined) {
    if (p === undefined || p === null) err('place.missing', id);
    else if (!isObj(p) || !SUPPORTED.place.includes(p.kind)) err('place.kind-unsupported', id, {kind: String(p?.kind)});
    else {
      if (!num(p.lat, -90, 90) || !num(p.lon, -180, 180)) err('place.coordinates', id);
      if (p.kind === 'object') {
        if (!isShape(p.shape)) err('place.shape', id);
        else if (pointCount(p.shape) > LIMITS.shapePoints) err('place.shape-big', id, {max: LIMITS.shapePoints});
        if (p.osm !== undefined && !/^(node|way|relation)\/\d+$/.test(String(p.osm))) err('place.osm', id);
      }
      if (!num(p.radiusM, LIMITS.radiusMin, LIMITS.radiusMax)) err('place.radius', id, {min: LIMITS.radiusMin, max: LIMITS.radiusMax});
      else if (kinds.has('gps') && p.radiusM + (num(p.playerRadiusM, 0, LIMITS.playerRadiusMax) ? p.playerRadiusM : 0) < LIMITS.radiusGpsWarn) {
        warn('place.radius-small', id, {min: LIMITS.radiusGpsWarn});
      }
      if (!num(p.playerRadiusM, 0, LIMITS.playerRadiusMax)) err('place.player-radius', id, {max: LIMITS.playerRadiusMax});
      if (!num(p.exitBufferPct, 0, LIMITS.exitBufferMax)) err('place.exit-buffer', id, {max: LIMITS.exitBufferMax});
    }
  }
  if (!isObj(task.show) || !SUPPORTED.show.includes(task.show.mode)) err('show.mode-unsupported', id, {mode: String(task.show?.mode)});

  if (task.points !== undefined) {
    const pt = task.points;
    const ok = isObj(pt) && Object.keys(pt).every(k => k === 'base') && (pt.base === undefined || num(pt.base, -LIMITS.points, LIMITS.points));
    if (!ok) err('points.bad', id);
    else if (((quest.activities || []).find(a => a.id === task.activity)?.scoring || quest.settings?.scoring || 'none') === 'none' && Number(pt.base)) warn('points.ignored', id);
  }
  // Free Play (owner 2026-12-06): the hint ladder, eggs and reserve tasks are gone — blocks, hidden zones and activities
  for (const field of ['hints', 'hidden', 'reserve']) if (task[field] !== undefined) err('task.removed', id, {field});
}

// Every node must be reachable from the start, and from every reachable node some
// finish must be reachable (otherwise the player is stuck in a dead end or in a loop without an exit).
function checkGraph(start, nodes, out, err, warn) {
  const reachable = walk([start], id => out.get(id));
  const back = new Map([...nodes.keys()].map(id => [id, []]));
  for (const [from, list] of out) for (const to of list) back.get(to)?.push(from);
  const finishes = [...nodes.values()].filter(n => n.type === 'finish').map(n => n.id);
  const canFinish = walk(finishes, id => back.get(id));

  if (finishes.length && !finishes.some(id => reachable.has(id))) warn('quest.finish-unreachable');
  for (const [id] of nodes) {
    if (!reachable.has(id)) warn('node.unreachable', id);
    else if (finishes.length && !canFinish.has(id)) warn('node.no-way-to-finish', id);
  }
}

function walk(from, next) {
  const seen = new Set(from);
  const stack = [...from];
  while (stack.length) for (const id of next(stack.pop()) || []) if (!seen.has(id)) { seen.add(id); stack.push(id); }
  return seen;
}

function clean(issue) {
  for (const key of Object.keys(issue)) if (issue[key] === undefined) delete issue[key];
  return issue;
}

// Items (K2, docs/SCENARIO_LANGUAGE.md): a thing with any properties and an emoji — universal, as Wherigo Item /
// RPG Maker items; where it is: nowhere, the player's backpack or a step's place on the map.
export const ITEM_WHERE = ['nowhere', 'player', 'step'];
// П2 (owner 2026-12-06): own properties of any object of the world — zones, characters, activities — as items have
const badProps = props => props !== undefined && (!isObj(props) || Object.keys(props).length > LIMITS.itemProps
  || Object.entries(props).some(([k, v]) => !ID_RE.test(k) || !(typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 200))));
function checkItems(quest, err) {
  if (quest.items === undefined) return;
  if (!Array.isArray(quest.items) || quest.items.length > LIMITS.items) { err('quest.items'); return; }
  const steps = new Set([...(quest.nodes || []).map(n => n?.id), ...(Array.isArray(quest.zones) ? quest.zones.map(z => z?.id) : [])]); // a step or a zone (Free Play)
  const seen = new Set();
  // Item classes and instances (owner 2026-12-06): a class has no place; an instance names its class (`of`)
  const classes = new Set(quest.items.filter(i => isObj(i) && !i.of).map(i => String(i.id)));
  for (const it of quest.items) {
    const id = String(it?.id ?? '');
    if (!isObj(it) || !ID_RE.test(id) || seen.has(id)) { err('item.id', undefined, {id}); continue; }
    seen.add(id);
    const instance = it.of !== undefined;
    if (instance && !classes.has(String(it.of))) err('item.of', undefined, {id, of: String(it.of)});
    if (!instance && it.start !== undefined) err('item.class-start', undefined, {id});
    if (instance && (it.commands !== undefined || it.take !== undefined)) err('item.instance-commands', undefined, {id});
    if (instance ? it.title !== undefined && !isText(it.title, LIMITS.title) : !isText(it.title, LIMITS.title)) err('item.title', undefined, {id});
    if (it.icon !== undefined && (typeof it.icon !== 'string' || it.icon.length > 16)) err('item.icon', undefined, {id});
    if (it.text !== undefined && !(typeof it.text === 'string' && it.text.length <= LIMITS.text)) err('item.text', undefined, {id});
    if (it.hidden !== undefined && typeof it.hidden !== 'boolean') err('item.hidden', undefined, {id});
    const props = it.props ?? {};
    if (!isObj(props) || Object.keys(props).length > LIMITS.itemProps
      || Object.entries(props).some(([k, v]) => !ID_RE.test(k) || !(typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 200)))) err('item.props', undefined, {id});
    const w = it.start ?? {where: 'nowhere'};
    if (!isObj(w) || !ITEM_WHERE.includes(w.where) || (w.where === 'step' && !steps.has(w.step))) err('item.start', undefined, {id});
    if (it.media !== undefined && !isObj(it.media)) err('item.props', undefined, {id}); // reserved for pictures (paid plan)
    if (it.take !== undefined && typeof it.take !== 'boolean') err('item.props', undefined, {id});
    checkCommands(it.commands, id, err);
    // D-079: where a thing is worn («hand» for now) and a sensor it carries — for any universe: a detector of anomalies,
    // a dowsing rod, a metal detector, a magic compass — the scenarist names the zones' tag, the range, the word shown
    if (it.wear !== undefined && (instance || !WEAR_SLOTS.includes(it.wear))) err('item.wear', undefined, {id});
    if (it.sensor !== undefined && (instance || !okSensor(it.sensor))) err('item.sensor', undefined, {id});
  }
}

/** D-079: slots of the paper doll that work; head, neck, body, the second hand come with their things and mechanics. */
export const WEAR_SLOTS = Object.freeze(['hand']);
export const SENSOR_SOUNDS = Object.freeze(['click', 'beep', 'none']);
export const SENSOR_LIMITS = Object.freeze({tag: 30, label: 24, range: [5, 2000]});
const okSensor = v => isObj(v) && typeof v.tag === 'string' && v.tag.trim() && v.tag.length <= SENSOR_LIMITS.tag
  && Number.isFinite(v.range) && v.range >= SENSOR_LIMITS.range[0] && v.range <= SENSOR_LIMITS.range[1]
  && (v.label === undefined || (typeof v.label === 'string' && v.label.length <= SENSOR_LIMITS.label))
  && (v.sound === undefined || SENSOR_SOUNDS.includes(v.sound))
  && Object.keys(v).every(k => ['tag', 'range', 'label', 'sound'].includes(k));

// Zones (K3, docs/SCENARIO_LANGUAGE.md §13): a named place on the map with no task — a circle or an object's contour
// (the same place record as a task's, so the same arrival rules and drawing), as Wherigo Zone / GDevelop regions.
export const ZONE_DEFAULTS = Object.freeze({radiusM: 50, playerRadiusM: 15, exitBufferPct: 15}); // D-097: 10 → 15 m after the field («под стенку впритык»)
// Mini-games of the quest (D-050): settings by id — kind, difficulty, title, rules, colours; the logic calls them by id.
function checkMinigames(quest, err) {
  if (quest.minigames === undefined) return;
  if (!Array.isArray(quest.minigames) || quest.minigames.length > LIMITS.minigames) { err('quest.minigames'); return; }
  const seen = new Set();
  for (const m of quest.minigames) {
    const id = String(m?.id ?? '');
    if (!isObj(m) || !ID_RE.test(id) || seen.has(id) || MINIGAMES[id]) { err('minigame.id', undefined, {id}); continue; }
    seen.add(id);
    let ok = Boolean(MINIGAMES[m.kind]) && isText(m.title, LIMITS.title)
      && (m.rules === undefined || (typeof m.rules === 'string' && m.rules.length <= LIMITS.text))
      && (m.colours === undefined || (isObj(m.colours) && Object.entries(m.colours).every(([k, v]) => MINIGAME_COLOURS.includes(k) && isHexColour(v))));
    if (ok && m.params !== undefined) { try { cleanParams(m.kind, m.params); } catch { ok = false; } }
    // D-062: the leave rule of the list entry (mode, warning text, seconds)
    if (ok) { try { leaveRule(m, null); } catch { ok = false; } }
    if (ok && Object.keys(m).some(k => !['id', 'kind', 'title', 'params', 'rules', 'colours', 'leave', 'leaveText', 'leaveSeconds'].includes(k))) ok = false;
    if (!ok) err('minigame.fields', undefined, {id});
  }
}

function checkZones(quest, err) {
  if (quest.zones === undefined) return;
  if (!Array.isArray(quest.zones) || quest.zones.length > LIMITS.zones) { err('quest.zones'); return; }
  const seen = new Set();
  for (const z of quest.zones) {
    const id = String(z?.id ?? '');
    if (!isObj(z) || !ID_RE.test(id) || seen.has(id)) { err('zone.id', undefined, {id}); continue; }
    seen.add(id);
    if (!isText(z.title, LIMITS.title)) err('zone.title', undefined, {id});
    if (badProps(z.props)) err('item.props', undefined, {id});
    const p = z.place;
    const ok = isObj(p) && ['circle', 'object'].includes(p.kind) && num(p.lat, -90, 90) && num(p.lon, -180, 180)
      && num(p.radiusM, LIMITS.radiusMin, LIMITS.radiusMax) && num(p.playerRadiusM, 0, LIMITS.playerRadiusMax)
      && num(p.exitBufferPct, 0, LIMITS.exitBufferMax)
      && (p.kind === 'circle' || (isShape(p.shape) && pointCount(p.shape) <= LIMITS.shapePoints));
    if (!ok) err('zone.place', undefined, {id});
    if (z.visible !== undefined && typeof z.visible !== 'boolean') err('zone.place', undefined, {id});
    // D-055: «звать игрока» — the invitation badge and the tappable map spot; off = a quiet zone
    if (z.invite !== undefined && typeof z.invite !== 'boolean') err('zone.place', undefined, {id});
    // a zone as an object to interact with (D-049, proximity interaction): its card in «Сейчас» while the player is inside
    if (z.icon !== undefined && (typeof z.icon !== 'string' || z.icon.length > 16)) err('zone.card', undefined, {id});
    if (z.text !== undefined && !(typeof z.text === 'string' && z.text.length <= LIMITS.text)) err('zone.card', undefined, {id});
    if (z.alert !== undefined && typeof z.alert !== 'boolean') err('zone.card', undefined, {id});
    checkCommands(z.commands, id, err);
    checkZoneStates(z, id, err, quest);
    if (z.sense !== undefined && !(typeof z.sense === 'string' && z.sense.trim() && z.sense.length <= SENSOR_LIMITS.tag)) err('zone.sense', undefined, {id});
    // D-110: «Не могу подойти → другое место» — spare spots of a point zone (the layout picks them on the same ways)
    if (z.alternates !== undefined && !(Array.isArray(z.alternates) && z.alternates.length <= ALTERNATES_MAX && p?.kind === 'circle'
      && z.alternates.every(a => isObj(a) && num(a.lat, -90, 90) && num(a.lon, -180, 180)))) err('zone.place', undefined, {id});
    if (z.carries !== undefined && !(Array.isArray(z.carries) && z.carries.length <= 4 && z.carries.every(c => (quest.characters || []).some(ch => ch.id === c)))) err('zone.place', undefined, {id});
  }
}
/** Spare spots a point zone may have (D-110). */
export const ALTERNATES_MAX = 3;

// D-078 доп. (owner 14.12 13:33): a zone's state table — per story state (new / active / done) its label for the player,
// its card text and its buttons: 'on' / 'hidden' / {off: reason}. A data-driven state machine of an interactable.
export const ZONE_STATE_KEYS = ['new', 'active', 'done'];
function checkZoneStates(z, id, err, quest) {
  if (z.states === undefined) return;
  const ids = new Set((z.commands || []).map(c => c?.id));
  const items = new Set((quest?.items || []).map(i => i?.id)); // D-079: «нужно в руке» — a thing or a class
  const ok = isObj(z.states) && Object.entries(z.states).every(([k, v]) => ZONE_STATE_KEYS.includes(k) && isObj(v)
    && (v.label === undefined || isText(v.label, LIMITS.command))
    && (v.text === undefined || (typeof v.text === 'string' && v.text.length <= LIMITS.text))
    && (v.cmds === undefined || (isObj(v.cmds) && Object.entries(v.cmds).every(([c, r]) => ids.has(c)
      && (r === 'on' || r === 'hidden' || (isObj(r) && typeof (r.off ?? '') === 'string' && String(r.off ?? '').length <= 60
        && (r.hand === undefined || (typeof r.hand === 'string' && items.has(r.hand)))))))));
  if (!ok) err('zone.states', undefined, {id});
}

// K4 commands (Wherigo Commands): buttons of a character or an item; `with` — a command «с чем»: 'item' (from the
// backpack), 'near' (characters and things around), 'any' (both). 'take' is the built-in «Взять» of items.
export const COMMAND_WITH = ['item', 'near', 'any'];
function checkCommands(list, id, err) {
  if (list === undefined) return;
  if (!Array.isArray(list) || list.length > LIMITS.commands) { err('command.bad', undefined, {id}); return; }
  const seen = new Set();
  for (const c of list) {
    const cid = String(c?.id ?? '');
    if (!isObj(c) || !ID_RE.test(cid) || cid === 'take' || seen.has(cid) || !isText(c.title, LIMITS.command)
      || (c.with !== undefined && !COMMAND_WITH.includes(c.with)) || (c.on !== undefined && typeof c.on !== 'boolean')) { err('command.bad', undefined, {id, command: cid}); continue; }
    seen.add(cid);
  }
}

// K4 characters (Wherigo Character): someone on the map — a trader, a guard, a witness — with a place like a zone's.
function checkCharacters(quest, err) {
  if (quest.characters === undefined) return;
  if (!Array.isArray(quest.characters) || quest.characters.length > LIMITS.characters) { err('quest.characters'); return; }
  const items = new Set((quest.items || []).map(i => i?.id));
  const seen = new Set();
  for (const c of quest.characters) {
    const id = String(c?.id ?? '');
    if (!isObj(c) || !ID_RE.test(id) || seen.has(id) || items.has(id)) { err('character.id', undefined, {id}); continue; }
    seen.add(id);
    if (!isText(c.title, LIMITS.title)) err('character.title', undefined, {id});
    if (badProps(c.props)) err('item.props', undefined, {id});
    if (c.icon !== undefined && (typeof c.icon !== 'string' || c.icon.length > 16)) err('character.title', undefined, {id});
    if (c.text !== undefined && (typeof c.text !== 'string' || c.text.length > LIMITS.text)) err('character.title', undefined, {id});
    const p = c.place;
    const ok = isObj(p) && ['circle', 'object'].includes(p.kind) && num(p.lat, -90, 90) && num(p.lon, -180, 180)
      && num(p.radiusM, LIMITS.radiusMin, LIMITS.radiusMax) && num(p.playerRadiusM, 0, LIMITS.playerRadiusMax)
      && num(p.exitBufferPct, 0, LIMITS.exitBufferMax) && (p.kind === 'circle' || (isShape(p.shape) && pointCount(p.shape) <= LIMITS.shapePoints));
    if (!ok) err('character.place', undefined, {id});
    if (c.visible !== undefined && typeof c.visible !== 'boolean') err('character.place', undefined, {id});
    if (c.invite !== undefined && typeof c.invite !== 'boolean') err('character.place', undefined, {id});
    // Ink dialogue (owner 2026-12-06): plain text that must compile; the first error with its line
    if (c.dialog !== undefined) {
      if (typeof c.dialog !== 'string' || c.dialog.length > DIALOG_LIMIT) err('character.dialog', undefined, {id, error: `≤ ${DIALOG_LIMIT}`});
      else if (c.dialog.trim()) { const r = compileDialog(c.dialog, scriptFunctions(quest.script?.code)); if (r.errors.length) err('character.dialog', undefined, {id, error: r.errors[0]}); }
    }
    checkCommands(c.commands, id, err);
  }
}

function result(issues) {
  return {ok: !issues.some(i => i.level === 'error'), issues};
}

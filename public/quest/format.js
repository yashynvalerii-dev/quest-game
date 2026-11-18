// Quest format v1 — the engine's language (owner decisions 2026-11-01 / 2026-11-18, docs/SCENARIO_FORMAT.md).
// Pure module: no DOM, no network. Used by the constructor, the validator, the game and the tests alike.
//
// validateQuest(quest) never throws: it returns {ok, issues}. Each issue is {level, code, node?, params?};
// the text a person reads lives in the locale under `issue.<code>` (never in code).

export const FORMAT = 'quest-game/scenario';
export const FORMAT_VERSION = 1;

export const STATUSES = Object.freeze(['draft', 'active', 'disabled']);
export const NODE_TYPES = Object.freeze(['task', 'wait-all', 'finish']);
// What the engine of this version can play. The format already names more (docs/SCENARIO_FORMAT.md §2.1);
// those are reported as "not supported yet" instead of being silently ignored.
export const SUPPORTED = Object.freeze({
  who: ['each'],
  place: ['circle'],
  show: ['text', 'map-point', 'distance'],
  complete: ['arrive-confirm'],
});
export const DEFAULTS = Object.freeze({radiusM: 30, playerRadiusM: 30, exitBufferPct: 15, button: 'Отметиться'});
export const RADIUS_PRESETS = Object.freeze([15, 30, 50]);
export const LIMITS = Object.freeze({
  title: 120, text: 2000, button: 40, nodes: 200, participants: 500,
  radiusMin: 1, radiusMax: 1000, radiusGpsWarn: 10, playerRadiusMax: 200, exitBufferMax: 100,
});

// Participant codes: 6 symbols without look-alikes (no 0/O, 1/I/L), owner decision 2026-11-01.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const ID_RE = /^[a-z0-9_-]{1,40}$/;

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

export function newTask(id, {lat, lon} = {}) {
  return {
    id, type: 'task', title: '', text: '', who: 'each', revision: 1,
    place: {kind: 'circle', lat, lon, radiusM: DEFAULTS.radiusM, playerRadiusM: DEFAULTS.playerRadiusM, exitBufferPct: DEFAULTS.exitBufferPct},
    show: {mode: 'map-point'},
    complete: {type: 'arrive-confirm', button: DEFAULTS.button},
  };
}

export function newQuest(id, title = '') {
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, id, title, status: 'draft',
    participants: [], start: 'end',
    nodes: [{id: 'end', type: 'finish', text: 'Квест пройден!'}],
    edges: [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Validation

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export function validateQuest(quest) {
  const issues = [];
  const err = (code, node, params) => issues.push(clean({level: 'error', code, node, params}));
  const warn = (code, node, params) => issues.push(clean({level: 'warning', code, node, params}));

  if (!isObj(quest)) { err('quest.not-object'); return result(issues); }
  if (quest.format !== FORMAT) { err('quest.format'); return result(issues); }
  if (quest.formatVersion !== FORMAT_VERSION) {
    // Old formats are not read (owner decision 2026-11-01): the editor offers to update the quest instead.
    err('quest.format-version', undefined, {found: quest.formatVersion, expected: FORMAT_VERSION});
    return result(issues);
  }
  if (!isText(quest.title, LIMITS.title)) err('quest.title');
  if (!STATUSES.includes(quest.status)) err('quest.status');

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

  // Nodes
  const nodes = new Map();
  if (!Array.isArray(quest.nodes) || quest.nodes.length === 0) { err('quest.nodes'); return result(issues); }
  if (quest.nodes.length > LIMITS.nodes) err('quest.nodes-too-many', undefined, {max: LIMITS.nodes});
  for (const node of quest.nodes) {
    if (!isObj(node) || typeof node.id !== 'string' || !ID_RE.test(node.id)) { err('node.id', undefined, {id: String(node?.id ?? '')}); continue; }
    if (nodes.has(node.id)) { err('node.duplicate', node.id); continue; }
    nodes.set(node.id, node);
    if (!NODE_TYPES.includes(node.type)) { err('node.type', node.id, {type: String(node.type)}); continue; }
    if (node.type === 'task') checkTask(node, err, warn);
    if (node.type === 'finish' && !isText(node.text, LIMITS.text)) err('finish.text', node.id);
  }
  if (!nodes.has(quest.start)) err('quest.start');
  if (![...nodes.values()].some(n => n.type === 'task')) err('quest.no-tasks');

  // Edges
  const out = new Map([...nodes.keys()].map(id => [id, []]));
  const incoming = new Map([...nodes.keys()].map(id => [id, 0]));
  if (!Array.isArray(quest.edges)) err('quest.edges');
  else for (const edge of quest.edges) {
    if (!isObj(edge) || !nodes.has(edge.from) || !nodes.has(edge.to)) {
      err('edge.unknown-node', undefined, {from: String(edge?.from ?? ''), to: String(edge?.to ?? '')});
      continue;
    }
    if (edge.when !== undefined) err('edge.condition-unsupported', edge.from); // conditions arrive after G1
    if (nodes.get(edge.from).type === 'finish') err('edge.from-finish', edge.from);
    out.get(edge.from).push(edge.to);
    incoming.set(edge.to, incoming.get(edge.to) + 1);
  }

  for (const [id, node] of nodes) {
    if (!NODE_TYPES.includes(node.type)) continue;
    const next = out.get(id);
    if (node.type !== 'finish' && next.length === 0) err('node.dead-end', id);
    // Without conditions two exits from a task are ambiguous; parallel splits come with roles after G1.
    if (node.type === 'task' && next.length > 1) err('node.ambiguous-exits', id, {count: next.length});
    if (node.type === 'wait-all' && incoming.get(id) < 2) warn('wait-all.single-input', id);
  }

  if (nodes.has(quest.start) && Array.isArray(quest.edges)) checkGraph(quest.start, nodes, out, err, warn);
  return result(issues);
}

function checkTask(task, err, warn) {
  const id = task.id;
  if (!isText(task.title, LIMITS.title)) err('task.title', id);
  if (!isText(task.text, LIMITS.text)) err('task.text', id);
  if (!Number.isInteger(task.revision) || task.revision < 1) err('task.revision', id);
  if (!SUPPORTED.who.includes(task.who)) err('task.who-unsupported', id, {who: String(task.who)});

  const p = task.place;
  if (!isObj(p) || !SUPPORTED.place.includes(p.kind)) err('place.kind-unsupported', id, {kind: String(p?.kind)});
  else {
    if (!num(p.lat, -90, 90) || !num(p.lon, -180, 180)) err('place.coordinates', id);
    if (!num(p.radiusM, LIMITS.radiusMin, LIMITS.radiusMax)) err('place.radius', id, {min: LIMITS.radiusMin, max: LIMITS.radiusMax});
    else if (p.radiusM + (num(p.playerRadiusM, 0, LIMITS.playerRadiusMax) ? p.playerRadiusM : 0) < LIMITS.radiusGpsWarn) {
      warn('place.radius-small', id, {min: LIMITS.radiusGpsWarn});
    }
    if (!num(p.playerRadiusM, 0, LIMITS.playerRadiusMax)) err('place.player-radius', id, {max: LIMITS.playerRadiusMax});
    if (!num(p.exitBufferPct, 0, LIMITS.exitBufferMax)) err('place.exit-buffer', id, {max: LIMITS.exitBufferMax});
  }

  if (!isObj(task.show) || !SUPPORTED.show.includes(task.show.mode)) err('show.mode-unsupported', id, {mode: String(task.show?.mode)});

  const c = task.complete;
  if (!isObj(c) || !SUPPORTED.complete.includes(c.type)) err('complete.type-unsupported', id, {type: String(c?.type)});
  else if (!isText(c.button, LIMITS.button)) err('complete.button', id, {max: LIMITS.button});
}

// Every node must be reachable from the start, and from every reachable node some finish must be reachable
// (otherwise the player is stuck in a dead end or in a loop without an exit).
function checkGraph(start, nodes, out, err, warn) {
  const reachable = walk([start], id => out.get(id));
  const back = new Map([...nodes.keys()].map(id => [id, []]));
  for (const [from, list] of out) for (const to of list) back.get(to).push(from);
  const finishes = [...nodes.values()].filter(n => n.type === 'finish').map(n => n.id);
  const canFinish = walk(finishes, id => back.get(id));

  if (!finishes.some(id => reachable.has(id))) err('quest.finish-unreachable');
  for (const id of nodes.keys()) {
    if (!reachable.has(id)) warn('node.unreachable', id);
    else if (!canFinish.has(id)) err('node.no-way-to-finish', id);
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

function result(issues) {
  return {ok: !issues.some(i => i.level === 'error'), issues};
}

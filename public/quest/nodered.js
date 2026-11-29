// Node-RED → quest format v2 (owner 2026-11-21: Node-RED is the window for drawing logic; a normal Node-RED Export is
// imported by Quest Game itself). Only the Quest Game palette (nodered/node-red-contrib-quest-game) is accepted:
// qg-quest, qg-task, qg-choice, qg-parallel, qg-message, qg-finish; comments are ignored, junctions are followed.
// A wire is an edge; outputs are tried top to bottom. Places come from Node-RED (owner 2026-11-22: picked on the
// qg map tab): a task without a point keeps the one set in the constructor when imported again. Object names for the
// player and map labels come from qg quest and the tasks. Pure; tested (tests/nodered.test.mjs).
import {FORMAT, FORMAT_VERSION, DEFAULTS, LIMITS} from './format.js';
import {newQrValue} from './edit.js';
import {isShape} from '../engine/shape.js';

// The palette file people download (public/downloads, built by `npm pack` in nodered/node-red-contrib-quest-game).
export const PALETTE_VERSION = '0.4.20';
export const PALETTE_FILE = `/downloads/node-red-contrib-quest-game-${PALETTE_VERSION}.tgz`;
export const EXAMPLE_FILE = '/downloads/node-red-demo-stone-forest.json';

export const QG_TYPES = ['qg-quest', 'qg-task', 'qg-choice', 'qg-parallel', 'qg-message', 'qg-finish'];
const IGNORED = ['tab', 'comment', 'group'];
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const QUEST_ID_RE = /^[a-z0-9_-]{1,40}$/;

/** Is this parsed JSON a Node-RED export (array of nodes, or the admin API {flows: [...]})? */
export function isNodeRedExport(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.flows) ? data.flows : null;
  return Boolean(list?.length && list.every(n => n && typeof n === 'object' && typeof n.type === 'string' && typeof n.id === 'string'));
}

/**
 * nodeRedToQuest(exported) → {quest | null, problems: [{level, code, node?, params?}]}
 * level "error" = the scheme cannot be converted as drawn; the quest then goes through the normal validator.
 */
export function nodeRedToQuest(exported) {
  const problems = [];
  // node: the block's name for people; nrId: the Node-RED id, so the editor can mark the block itself.
  const err = (code, node, params) => problems.push(clean({level: 'error', code, node: node && who(node), nrId: node?.id, params}));
  const warn = (code, node, params) => problems.push(clean({level: 'warning', code, node: node && who(node), nrId: node?.id, params}));
  const all = Array.isArray(exported) ? exported : Array.isArray(exported?.flows) ? exported.flows : [];

  const quests = all.filter(n => n.type === 'qg-quest');
  if (quests.length !== 1) { err(quests.length ? 'nr.many-quests' : 'nr.no-quest', undefined, {count: quests.length}); return {quest: null, problems, ids: {}}; }
  const head = quests[0];
  // The quest lives on the tab of its qg-quest block; other tabs of the export are ignored.
  const onTab = all.filter(n => n.id !== head.id && (head.z ? n.z === head.z : !IGNORED.includes(n.type)));
  const byNrId = new Map(onTab.map(n => [n.id, n]));
  const blocks = [];
  for (const n of onTab) {
    if (IGNORED.includes(n.type) || n.type === 'junction') continue;
    if (!QG_TYPES.includes(n.type)) { err('nr.foreign-node', n, {type: n.type}); continue; }
    if (n.d) { warn('nr.disabled', n); continue; }
    blocks.push(n);
  }

  // Ids: the block's own field, else derived from the Node-RED id (it has dots and may be long).
  const idOf = new Map();
  const used = new Set();
  for (const n of blocks) {
    let id = String(n.qid ?? '').trim();
    if (id && !ID_RE.test(id)) { err('nr.bad-id', n, {id}); id = ''; }
    if (!id) {
      id = `n${String(n.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}`;
      while (used.has(id)) id += 'x';
    } else if (used.has(id)) err('nr.duplicate-id', n, {id});
    used.add(id);
    idOf.set(n.id, id);
  }

  // Where does a wire lead? Junctions pass it on; a wire to a disabled or foreign block leads nowhere.
  const targets = (nrIds, seen = new Set()) => {
    const out = [];
    for (const t of nrIds || []) {
      if (seen.has(t)) continue;
      seen.add(t);
      const n = byNrId.get(t);
      if (n?.type === 'junction') out.push(...targets((n.wires || []).flat(), seen));
      else if (idOf.has(t)) out.push(idOf.get(t));
    }
    return out;
  };

  const nodes = [];
  const edges = [];
  const names = [];
  const parallelOf = new Map(); // task id → parallel id
  const addOutputs = (n, kind) => {
    const rules = Array.isArray(n.rules) ? n.rules : [];
    let plainSeen = false;
    (n.wires || []).forEach((wire, i) => {
      const to = targets(wire);
      const rule = rules[i] || {};
      const when = kind === 'choice' ? undefined : parseJson(rule.when, n, i, err);
      const effect = parseJson(rule.do, n, i, err);
      if (to.length && when === undefined && kind !== 'choice') {
        if (plainSeen) warn('nr.two-plain', n, {n: i + 1});
        plainSeen = true;
      } else if (to.length && plainSeen && kind !== 'choice') warn('nr.after-plain', n, {n: i + 1});
      for (const target of to) edges.push(clean({from: idOf.get(n.id), to: target, when, do: effect}));
    });
  };

  for (const n of blocks) {
    const id = idOf.get(n.id);
    if (n.type === 'qg-task') {
      const task = taskOf(n, id, err);
      nodes.push(task);
      if (task.place?.osm && text(n.playerName)) names.push({osm: task.place.osm, name: text(n.playerName)});
      addOutputs(n, 'task');
    } else if (n.type === 'qg-choice') {
      const options = [];
      const optionTitles = {}; // the output's label is the button the player sees (scenario department 29.11)
      (n.wires || []).forEach((w, i) => {
        for (const t of targets(w)) {
          if (!options.includes(t)) options.push(t);
          const label = text(n.rules?.[i]?.label);
          if (label && !optionTitles[t]) optionTitles[t] = label;
        }
      });
      nodes.push(clean({id, type: 'choice', title: text(n.title), text: text(n.text), options,
        optionTitles: Object.keys(optionTitles).length ? optionTitles : undefined, closeOthers: n.closeOthers === false ? false : undefined}));
      addOutputs(n, 'choice');
    } else if (n.type === 'qg-parallel') {
      const tasks = [...new Set(targets(n.wires?.[0]))];
      for (const t of tasks) {
        if (parallelOf.has(t) && parallelOf.get(t) !== id) err('nr.task-in-two-parallels', n, {id: t});
        parallelOf.set(t, id);
      }
      const need = String(n.need ?? 'all').trim();
      nodes.push({id, type: 'parallel', title: text(n.title), text: text(n.text), tasks, need: need === 'all' || need === '' ? 'all' : Number(need)});
      for (const to of targets(n.wires?.[1])) edges.push({from: id, to});
    } else if (n.type === 'qg-message') {
      nodes.push(clean({id, type: 'message', text: text(n.text), burn: n.burn ? true : undefined}));
      addOutputs(n, 'message');
    } else if (n.type === 'qg-finish') {
      nodes.push({id, type: 'finish', text: text(n.text)});
    }
  }
  // A task inside a parallel returns to it by itself: wires drawn from it would be ignored by the engine.
  for (const e of edges) {
    if (parallelOf.has(e.from)) warn('nr.parallel-task-wire', blocks.find(b => idOf.get(b.id) === e.from), {id: e.from});
  }
  const kept = edges.filter(e => !parallelOf.has(e.from));

  const start = targets(head.wires?.[0])[0];
  if (!start) err('nr.no-start', head);
  const questId = String(head.qid ?? '').trim();
  if (!QUEST_ID_RE.test(questId)) err('nr.quest-id', head, {id: questId});

  const quest = {
    format: FORMAT, formatVersion: FORMAT_VERSION, id: questId, title: text(head.title) || text(head.name), status: 'draft',
    settings: clean({mode: head.mode || 'event', scoring: head.scoring || 'none', contact: text(head.contact)}),
    vars: varsOf(head, err),
    participants: [],
    start: start ?? '',
    nodes, edges: kept,
  };
  for (const n of Array.isArray(head.names) ? head.names : []) {
    if (text(n?.brokerId) && text(n?.name)) names.push({osm: text(n.brokerId), name: text(n.name)});
  }
  const seenNames = new Map();
  for (const n of names) seenNames.set(n.osm, n); // the later one (qg quest list) wins over a task's name
  if (seenNames.size) quest.names = [...seenNames.values()];
  const labels = (Array.isArray(head.labels) ? head.labels : [])
    .filter(l => text(l?.text) && num(l.lat) !== undefined && num(l.lon) !== undefined)
    .map(l => ({lat: num(l.lat), lon: num(l.lon), text: text(l.text)}));
  if (labels.length) quest.labels = labels;
  // quest node id → Node-RED block id (the validator speaks in quest ids; the editor marks blocks)
  const ids = Object.fromEntries([...idOf].map(([nr, q]) => [q, nr]));
  return {quest, problems, ids, headId: head.id};
}

/** Re-import keeps what is set outside Node-RED: places of tasks without a point in the scheme, and participants. */
export function keepPlaces(imported, existing) {
  if (!existing || !Array.isArray(existing.nodes)) return imported;
  const old = new Map(existing.nodes.map(n => [n.id, n]));
  return {
    ...imported,
    participants: imported.participants?.length ? imported.participants : existing.participants || [],
    nodes: imported.nodes.map(n => (n.type === 'task' && n.place === undefined && old.get(n.id)?.place ? {...n, place: old.get(n.id).place} : n)),
  };
}

/** Which points move (or appear, or vanish) when this import replaces the saved quest: [{id, title, change, m}]. */
export function placeChanges(imported, existing) {
  if (!existing || !Array.isArray(existing.nodes)) return [];
  const old = new Map(existing.nodes.map(n => [n.id, n]));
  const out = [];
  for (const n of imported.nodes) {
    if (n.type !== 'task') continue;
    const a = old.get(n.id)?.place;
    const b = n.place;
    if (!a || !b) continue;
    const m = Math.round(distance(a, b));
    if (m >= 1) out.push({id: n.id, title: n.title, m});
  }
  return out;
}

function distance(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

function placeOf(n, err) {
  const lat = num(n.lat);
  const lon = num(n.lon);
  if (lat === undefined && lon === undefined) return undefined;
  if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) { err('nr.place', n); return undefined; }
  const radiusM = num(n.radiusM) ?? DEFAULTS.radiusM;
  const playerRadiusM = num(n.playerRadiusM) ?? DEFAULTS.playerRadiusM;
  const exitBufferPct = num(n.exitBufferPct) ?? DEFAULTS.exitBufferPct;
  if (radiusM < LIMITS.radiusMin || radiusM > LIMITS.radiusMax) err('nr.radius', n, {min: LIMITS.radiusMin, max: LIMITS.radiusMax});
  // Э2: a task taken from an object counts by its contour unless the block says "по кругу".
  let shape = null;
  if (n.zone !== 'circle' && n.shape) {
    try { shape = typeof n.shape === 'string' ? JSON.parse(n.shape) : n.shape; } catch { shape = null; }
    if (!isShape(shape)) { err('nr.shape', n); shape = null; }
  }
  if (shape) return clean({kind: 'object', lat, lon, radiusM, playerRadiusM, exitBufferPct, osm: text(n.brokerId) || undefined, shape});
  return clean({kind: 'circle', lat, lon, radiusM, playerRadiusM, exitBufferPct, osm: text(n.brokerId) || undefined});
}

function taskOf(n, id, err) {
  const list = [];
  if (n.gps) list.push({kind: 'gps', confirm: text(n.confirm) || 'Я на месте'});
  if (text(n.code)) list.push({kind: 'code', value: text(n.code)});
  if (n.qr) list.push({kind: 'qr', value: text(n.qrValue) || newQrValue()});
  const answers = String(n.answer ?? '').split(/[\n;]/).map(s => s.trim()).filter(Boolean);
  if (answers.length) list.push(clean({kind: 'answer', values: answers, attempts: int(n.attempts)}));
  const needText = String(n.need ?? 'all').trim();
  const need = needText === 'any' || needText === 'all' || needText === '' ? (needText || 'all') : Number(needText);

  const points = clean({base: num(n.points), norm: text(n.norm) || undefined, late: num(n.late), early: num(n.early), min: num(n.min)});
  const hints = (Array.isArray(n.hints) ? n.hints : []).filter(h => text(h?.text)).map(h => clean({
    text: text(h.text), cost: num(h.cost), when: num(h.idle) ? {idle: `${num(h.idle)}m`} : undefined,
  }));
  if (n.hidden && n.reserve) err('nr.hidden-reserve', n);
  return clean({
    id, type: 'task', title: text(n.title), text: text(n.text), revision: 1,
    show: {mode: n.show || 'text'},
    place: placeOf(n, err),
    checks: {need, list},
    points: Object.keys(points).length ? points : undefined,
    hints: hints.length ? hints : undefined,
    hidden: n.hidden ? true : undefined,
    reserve: n.reserve ? true : undefined,
  });
}

function varsOf(head, err) {
  return (Array.isArray(head.vars) ? head.vars : []).filter(v => text(v?.id)).map(v => {
    const id = text(v.id);
    if (!ID_RE.test(id)) err('nr.var-id', head, {id});
    // K1: number, text, bool, list besides flag and counter (docs/SCENARIO_LANGUAGE.md)
    const raw = text(v.initial);
    if (v.kind === 'counter' || v.kind === 'number') return {id, kind: v.kind, initial: num(v.initial) ?? 0};
    if (v.kind === 'bool') return {id, kind: 'bool', initial: /^(true|да|1|yes)$/i.test(raw)};
    if (v.kind === 'list') {
      let list = [];
      if (raw.startsWith('[')) { try { list = JSON.parse(raw); } catch { err('nr.var-initial', head, {id}); } }
      else if (raw) list = raw.split(';').map(x => x.trim()).filter(Boolean).map(x => (Number.isFinite(Number(x)) ? Number(x) : x));
      return {id, kind: 'list', initial: Array.isArray(list) ? list : []};
    }
    return {id, kind: v.kind === 'text' ? 'text' : 'flag', initial: raw || null};
  });
}

function parseJson(value, n, i, err) {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  if (typeof value === 'object') return value;
  try {
    const v = JSON.parse(value);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : (err('nr.json', n, {n: i + 1}), undefined);
  } catch {
    err('nr.json', n, {n: i + 1});
    return undefined;
  }
}

const who = n => (n ? String(n.title || n.name || n.qid || `${n.type} ${n.id}`) : undefined);
const text = v => (v === undefined || v === null ? '' : String(v).trim());
const num = v => (v === '' || v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
const int = v => (Number.isInteger(num(v)) ? num(v) : undefined);

function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '') delete o[k];
  return o;
}

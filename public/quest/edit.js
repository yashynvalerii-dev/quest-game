// Editing a quest in the constructor (G1 step 2.3, Э1б). Pure functions over format v2 (public/quest/format.js):
// every function takes a quest and returns a NEW quest, so the screen can compare, undo or save safely.
// Until the graph editor, tasks stand in one line: the order of tasks in `nodes` is the order of play and edges are
// derived from it. Hidden tasks (easter eggs) and reserve tasks live outside that line.
import {newTask, newQuest, LIMITS} from './format.js';

// Free Play stage 2 (owner 2026-12-05): the world holds activities — each is its own line of tasks with its own finish.

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function randomId(prefix, length = 10, randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  let id = prefix;
  for (const byte of randomBytes(length)) id += ID_ALPHABET[byte % ID_ALPHABET.length];
  return id;
}

export function createQuest(title, id = randomId('q-')) {
  return newQuest(id, title);
}

export const tasksOf = (quest, act) => quest.nodes.filter(n => n.type === 'task' && (act === undefined || n.activity === act));
export const activitiesOf = quest => quest.activities || [];
/** The finish of an activity's line (without an activity: the first finish of the world). */
export const finishOf = (quest, act) => quest.nodes.find(n => n.type === 'finish' && (act === undefined || n.activity === act));

export const inLine = t => !t.hidden && !t.reserve;

// Rebuilds every activity's start and the edges from the order of its tasks: t1 -> t2 -> ... -> finish.
// Free Play: a line and its finish are optional — an activity without steps has no start.
export function relink(quest) {
  const q = structuredClone(quest);
  delete q.start;
  q.activities = activitiesOf(q);
  q.edges = [];
  for (const a of q.activities) {
    const order = tasksOf(q, a.id).filter(inLine).map(t => t.id);
    const end = finishOf(q, a.id)?.id;
    const chain = end ? [...order, end] : order;
    if (chain.length) a.start = chain[0]; else delete a.start;
    q.edges.push(...chain.slice(1).map((to, i) => ({from: chain[i], to})));
  }
  return q;
}

function freeId(quest, prefix) {
  const used = new Set([...quest.nodes.map(n => n.id), ...activitiesOf(quest).map(a => a.id)]);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** A new activity (starts with the game by default). */
export function addActivity(quest, title) {
  if (activitiesOf(quest).length >= LIMITS.activities) throw new RangeError('too many activities');
  const q = structuredClone(quest);
  const id = freeId(q, 'a');
  q.activities = [...activitiesOf(q), {id, title: title || id, launch: 'auto'}];
  return {quest: relink(q), id};
}
export function updateActivity(quest, id, patch) {
  const q = structuredClone(quest);
  const a = activitiesOf(q).find(x => x.id === id);
  if (!a) return q;
  for (const [key, value] of Object.entries(patch)) if (value === undefined) delete a[key]; else a[key] = value;
  return relink(q);
}
/** Removes the activity with its steps (eggs and reserve tasks of it stay in the world). */
export function removeActivity(quest, id) {
  const q = structuredClone(quest);
  q.activities = activitiesOf(q).filter(a => a.id !== id);
  q.nodes = q.nodes.filter(n => n.activity !== id || (n.type === 'task' && !inLine(n)));
  for (const n of q.nodes) if (n.activity === id) delete n.activity;
  return relink(q);
}
/** Moves a task into another activity (to the end of its line). */
export function moveTaskTo(quest, taskId, act) {
  const q = structuredClone(quest);
  const i = q.nodes.findIndex(n => n.id === taskId && n.type === 'task');
  if (i < 0 || !activitiesOf(q).some(a => a.id === act)) return q;
  const [task] = q.nodes.splice(i, 1);
  task.activity = act;
  insertInto(q, task, act);
  return relink(q);
}
// Steps of one activity stay together in `nodes` (before its finish), so numbers in the tree and on the map run in order.
function insertInto(q, task, act) {
  const fin = q.nodes.findIndex(n => n.type === 'finish' && n.activity === act);
  const last = q.nodes.findLastIndex(n => n.activity === act);
  q.nodes.splice(fin >= 0 ? fin : last >= 0 ? last + 1 : q.nodes.length, 0, task);
}

/** Free Play: the finish of an activity is added on purpose (an activity may have none). */
export function addFinish(quest, act, text = 'Готово!') {
  if (finishOf(quest, act) || !activitiesOf(quest).some(a => a.id === act)) return quest;
  const q = structuredClone(quest);
  q.nodes.push({id: freeId(q, 'end'), type: 'finish', text, activity: act});
  return relink(q);
}
export function removeFinish(quest, act) {
  const q = structuredClone(quest);
  q.nodes = q.nodes.filter(n => !(n.type === 'finish' && n.activity === act));
  return relink(q);
}
/** Patch of the finish of an activity: text, result («done» / «failed»), ends (also ends the game). */
export function updateFinish(quest, act, patch) {
  const q = structuredClone(quest);
  const f = finishOf(q, act);
  if (!f) return q;
  for (const [key, value] of Object.entries(patch)) if (value === undefined) delete f[key]; else f[key] = value;
  return q;
}

/** A task at the end of an activity's line (before its finish). */
export function addTask(quest, point = {}, act) {
  if (quest.nodes.length >= LIMITS.nodes) throw new RangeError('too many nodes');
  if (!activitiesOf(quest).some(a => a.id === act)) throw new RangeError('unknown activity');
  const q = structuredClone(quest);
  const id = freeId(q, 't');
  const task = newTask(id, point);
  task.title = '';
  task.activity = act;
  insertInto(q, task, act);
  return {quest: relink(q), id};
}

export function removeTask(quest, id) {
  const q = structuredClone(quest);
  q.nodes = q.nodes.filter(n => n.id !== id || n.type !== 'task');
  return relink(q);
}

// delta -1 = earlier in the walk, +1 = later — inside the task's own activity.
export function moveTask(quest, id, delta) {
  const q = structuredClone(quest);
  const me = q.nodes.find(n => n.id === id && n.type === 'task');
  if (!me) return q;
  const list = tasksOf(q, me.activity);
  const from = list.indexOf(me);
  const other = list[from + delta];
  if (!other) return q;
  const i = q.nodes.indexOf(me), j = q.nodes.indexOf(other);
  [q.nodes[i], q.nodes[j]] = [q.nodes[j], q.nodes[i]];
  return relink(q);
}

// Patch of a task: plain fields, and nested place / show / checks / points merged key by key; `undefined` removes a
// field. A switched-on quest counts edits (revision), so players and the journal see that a task changed (live edits).
// Switching hidden / reserve on or off moves the task out of or into the line.
export function updateTask(quest, id, patch) {
  let q = structuredClone(quest);
  const task = q.nodes.find(n => n.id === id && n.type === 'task');
  if (!task) return q;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete task[key];
    else if (['place', 'show', 'checks', 'points'].includes(key) && value && typeof value === 'object' && !Array.isArray(value)) task[key] = {...task[key], ...value};
    else task[key] = value;
  }
  if (q.status !== 'draft') task.revision = (task.revision || 1) + 1;
  if ('hidden' in patch || 'reserve' in patch) q = relink(q);
  return q;
}

/** Add, change (patch) or remove (null) one check of a task by its kind. */
export function setCheck(quest, id, kind, patch) {
  const task = quest.nodes.find(n => n.id === id && n.type === 'task');
  if (!task) return structuredClone(quest);
  let list = structuredClone(task.checks?.list || []);
  const i = list.findIndex(c => c.kind === kind);
  if (patch === null) list = list.filter(c => c.kind !== kind);
  else if (i >= 0) list[i] = {...list[i], ...patch, kind};
  else list.push({...CHECK_DEFAULTS[kind], ...patch, kind});
  let need = task.checks?.need ?? 'all';
  if (Number.isInteger(need) && need > list.length) need = 'all';
  return updateTask(quest, id, {checks: {need, list}});
}

/** A QR text nobody guesses: QG- and 6 symbols. */
export const newQrValue = () => `QG-${randomId('', 6).toUpperCase()}`;
const CHECK_DEFAULTS = {gps: {confirm: 'Отметиться'}, code: {value: ''}, qr: {value: ''}, answer: {values: [], attempts: 3}};

/** Hints ladder: replace the whole list (the screen edits rows). */
export function setHints(quest, id, hints) {
  return updateTask(quest, id, {hints: hints.length ? hints : undefined});
}

export function setSettings(quest, patch) {
  const q = structuredClone(quest);
  q.settings = {...(q.settings || {}), ...patch};
  return q;
}

export function setFinishText(quest, act, text) {
  return updateFinish(quest, act, {text});
}

export function setTitle(quest, title) {
  return {...structuredClone(quest), title};
}

// Coordinates as people paste them (same rules as Radar Fox b0041):
// "50.97, 11.02" · "50,97 11,02" (decimal commas, space between) · "50.97 11.02" · "50.97;11.02"
// · Google Maps links with !3d<lat>!4d<lon> (the place) or @<lat>,<lon> (the view).
// "51,01,11,00" without a space is ambiguous and rejected.
export function parseCoordinates(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  let m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) || s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (!m) m = s.match(/^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) m = s.match(/^(-?\d+(?:[.,]\d+)?)\s*[;\s]\s*(-?\d+(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.'));
  const lon = Number(m[2].replace(',', '.'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {lat: round(lat), lon: round(lon)};
}

// 6 decimals ≈ 10 cm: more than GPS can tell, less noise in the stored quest.
export const round = v => Math.round(v * 1e6) / 1e6;

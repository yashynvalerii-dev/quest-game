// Editing a quest in the constructor (G1 step 2.3, Э1б). Pure functions over format v2 (public/quest/format.js):
// every function takes a quest and returns a NEW quest, so the screen can compare, undo or save safely.
// Until the graph editor, tasks stand in one line: the order of tasks in `nodes` is the order of play and edges are
// derived from it. Hidden tasks (easter eggs) and reserve tasks live outside that line.
import {newTask, newQuest, LIMITS} from './format.js';

const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function randomId(prefix, length = 10, randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  let id = prefix;
  for (const byte of randomBytes(length)) id += ID_ALPHABET[byte % ID_ALPHABET.length];
  return id;
}

export function createQuest(title, id = randomId('q-')) {
  return newQuest(id, title);
}

export const tasksOf = quest => quest.nodes.filter(n => n.type === 'task');
export const finishOf = quest => quest.nodes.find(n => n.type === 'finish');

export const inLine = t => !t.hidden && !t.reserve;

// Rebuilds start and edges from the order of tasks in the line: t1 -> t2 -> ... -> finish. Free Play: the line and
// its finish are optional — no tasks and no finish = no start (an empty world).
export function relink(quest) {
  const q = structuredClone(quest);
  const order = tasksOf(q).filter(inLine).map(t => t.id);
  const end = finishOf(q)?.id;
  const chain = end ? [...order, end] : order;
  if (chain.length) q.start = chain[0]; else delete q.start;
  q.edges = chain.slice(1).map((to, i) => ({from: chain[i], to}));
  return q;
}

/** Free Play: the finish of the line is added on purpose (a world may have none). */
export function addFinish(quest, text = 'Квест пройден!') {
  if (finishOf(quest)) return quest;
  const q = structuredClone(quest);
  const used = new Set(q.nodes.map(n => n.id));
  q.nodes.push({id: used.has('end') ? `end${q.nodes.length}` : 'end', type: 'finish', text});
  return relink(q);
}
export function removeFinish(quest) {
  const q = structuredClone(quest);
  q.nodes = q.nodes.filter(n => n.type !== 'finish');
  return relink(q);
}

function nextTaskId(quest) {
  const used = new Set(quest.nodes.map(n => n.id));
  let n = 1;
  while (used.has(`t${n}`)) n += 1;
  return `t${n}`;
}

export function addTask(quest, point = {}) {
  if (quest.nodes.length >= LIMITS.nodes) throw new RangeError('too many nodes');
  const q = structuredClone(quest);
  const id = nextTaskId(q);
  const task = newTask(id, point);
  task.title = '';
  const finishIndex = q.nodes.findIndex(n => n.type === 'finish');
  if (finishIndex < 0) q.nodes.push(task); else q.nodes.splice(finishIndex, 0, task);
  return {quest: relink(q), id};
}

export function removeTask(quest, id) {
  const q = structuredClone(quest);
  q.nodes = q.nodes.filter(n => n.id !== id || n.type !== 'task');
  return relink(q);
}

// delta -1 = earlier in the walk, +1 = later.
export function moveTask(quest, id, delta) {
  const q = structuredClone(quest);
  const list = tasksOf(q);
  const from = list.findIndex(t => t.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return q;
  [list[from], list[to]] = [list[to], list[from]];
  q.nodes = [...list, ...q.nodes.filter(n => n.type !== 'task')];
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

export function setFinishText(quest, text) {
  const q = structuredClone(quest);
  if (!finishOf(q)) return q;
  finishOf(q).text = text;
  return q;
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

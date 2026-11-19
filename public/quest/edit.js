// Editing a quest in the constructor (G1 step 2.3). Pure functions over the format of public/quest/format.js:
// every function takes a quest and returns a NEW quest, so the screen can compare, undo or save safely.
// G1 keeps tasks in one line: the order of tasks in `nodes` is the order of play, edges are derived from it.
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

// Rebuilds start and edges from the order of tasks: t1 -> t2 -> ... -> finish.
export function relink(quest) {
  const q = structuredClone(quest);
  const order = tasksOf(q).map(t => t.id);
  const end = finishOf(q).id;
  q.start = order[0] ?? end;
  q.edges = [...order, end].slice(1).map((to, i) => ({from: order[i], to}));
  return q;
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
  q.nodes.splice(finishIndex, 0, task);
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

// Patch of a task: plain fields, and nested place / show / complete merged key by key.
// A switched-on quest counts edits (revision), so players and the journal can see that a task changed (live edits).
export function updateTask(quest, id, patch) {
  const q = structuredClone(quest);
  const task = q.nodes.find(n => n.id === id && n.type === 'task');
  if (!task) return q;
  for (const [key, value] of Object.entries(patch)) {
    if (['place', 'show', 'complete'].includes(key)) task[key] = {...task[key], ...value};
    else task[key] = value;
  }
  if (q.status !== 'draft') task.revision = (task.revision || 1) + 1;
  return q;
}

export function setFinishText(quest, text) {
  const q = structuredClone(quest);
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

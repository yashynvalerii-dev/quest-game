// Layer stack of the constructor map, Photoshop-style (owner decision 2026-11-19): every layer can be shown or
// hidden, moved up or down and given an opacity. Pure functions — tested in tests/stack.test.mjs.
//
// A stack is an array, TOP FIRST (like a layers panel): [{id, visible, opacity}]. Fixed layers:
//   'base'    — plain map picture (Leaflet + OSM tiles)
//   'objects' — Broker full-map objects
//   'ofm'     — OpenFreeMap objects of the whole planet (D-066, experiment; hidden until switched on; above Broker's:
//               a canvas on top takes the clicks, so the layer just switched on is the one that answers)
//   'route'   — line through the tasks in their order
//   'zones'   — K3 zones of the quest (above the route)
//   'grid'    — the Geohash grid (D-105, hidden until switched on; right above the picture, under the data)
// and one layer per task: 'task:<nodeId>'. Default order bottom → top: base, objects, route, tasks №1, №2… (last on top).

export const FIXED = Object.freeze(['base', 'objects', 'ofm', 'route', 'zones', 'grid']);
export const taskLayer = id => `task:${id}`;
export const isTaskLayer = id => id.startsWith('task:');

const clampOpacity = v => (Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 100) / 100)) : 1);
const entry = id => ({id, visible: true, opacity: 1});

/**
 * Bring a saved stack in line with the quest: drop layers of deleted tasks, add missing ones. A new task goes
 * right above the topmost existing task layer (or above 'route'), so it shows up where the organizer looks.
 */
export function normalizeStack(saved, taskIds) {
  const wanted = new Set([...FIXED, ...taskIds.map(taskLayer)]);
  const seen = new Set();
  const stack = [];
  for (const e of Array.isArray(saved) ? saved : []) {
    if (!e || typeof e.id !== 'string' || !wanted.has(e.id) || seen.has(e.id)) continue;
    seen.add(e.id);
    stack.push({id: e.id, visible: e.visible !== false, opacity: clampOpacity(e.opacity)});
  }
  for (const id of FIXED) {
    if (seen.has(id)) continue;
    seen.add(id);
    // fixed layers keep their default place: base at the bottom, objects above it, route above objects
    const below = {base: null, objects: 'base', ofm: 'objects', route: 'ofm', zones: 'route', grid: 'base'}[id];
    const at = below ? stack.findIndex(e => e.id === below) : -1;
    const add = id === 'ofm' || id === 'grid' ? {...entry(id), visible: false} : entry(id);
    if (at === -1) stack.push(add); else stack.splice(at, 0, add);
  }
  // missing task layers go on top of the task layers, the later task higher (a new task = a new top layer)
  const missing = taskIds.map(taskLayer).filter(id => !seen.has(id)).reverse();
  if (missing.length) {
    const topTask = stack.findIndex(e => isTaskLayer(e.id));
    const at = topTask === -1 ? stack.findIndex(e => e.id === 'zones') : topTask;
    stack.splice(Math.max(0, at), 0, ...missing.map(entry));
  }
  return stack;
}

/** Move a layer one step up (dir = -1, towards the top) or down (dir = +1). */
export function moveLayer(stack, id, dir) {
  const i = stack.findIndex(e => e.id === id);
  const j = i + dir;
  if (i === -1 || j < 0 || j >= stack.length) return stack;
  const next = stack.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function setLayer(stack, id, patch) {
  return stack.map(e => (e.id !== id ? e : {
    ...e,
    ...(patch.visible !== undefined ? {visible: Boolean(patch.visible)} : {}),
    ...(patch.opacity !== undefined ? {opacity: clampOpacity(patch.opacity)} : {}),
  }));
}

/** CSS z-index of each layer's pane: the top of the panel is the highest. Stays between Leaflet's tile and popup panes. */
export function zIndexes(stack) {
  const z = {};
  stack.forEach((e, i) => { z[e.id] = 590 - i; });
  return z;
}

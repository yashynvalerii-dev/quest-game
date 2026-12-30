// D-057 (owner 2026-12-12): the goal tracker of «Сейчас». One goal is in focus (the tracked quest of Witcher 3 / RDR2):
// a large card with its buttons, the steps of its activity as a checklist (WoW «1/3»), the bright mark on the map.
// The other open goals are short rows — main activities first (Skyrim / WoW), then the nearest (geo games) — at most
// three, the rest «ещё N → Поручения». A tap on a row pins it (📌, the engine event «focus», kept in the save).
// The distance is used and shown only for goals whose place the player is shown (map point / distance mode):
// a hidden place is never revealed by the order or by a number.

export const ROWS = 3;

/** The metres to a goal the player may know, or null. */
export function knownDistance(task) {
  return ['map-point', 'distance'].includes(task?.show) && Number.isFinite(task?.distance) ? task.distance : null;
}

function order(a, b) {
  if (a.main !== b.main) return a.main ? -1 : 1;
  const da = knownDistance(a), db = knownDistance(b);
  if (da !== null || db !== null) {
    if (da === null) return 1;
    if (db === null) return -1;
    if (da !== db) return da - db;
  }
  return (a.since ?? 0) - (b.since ?? 0);
}

/**
 * view — viewOf(). Returns {focus, rows, more}: focus — the task in focus (or null); rows — the next goals as rows
 * (at most ROWS); more — how many open goals are not listed.
 */
export function goalsOf(view, rows = ROWS) {
  const tasks = (view?.items || []).filter(i => i.kind === 'task');
  if (!tasks.length) return {focus: null, rows: [], more: 0};
  const sorted = [...tasks].sort(order);
  const focus = tasks.find(t => t.id === view.focusPref) || sorted[0];
  const rest = sorted.filter(t => t !== focus);
  return {focus, rows: rest.slice(0, rows), more: Math.max(0, rest.length - rows)};
}

/** The steps of the focus goal's activity as a checklist (only when it has more than one step the player knows). */
export function stepsOf(view, task) {
  const act = (view?.activities || []).find(a => a.id === task?.activity);
  const steps = act?.tasks || [];
  if (steps.length < 2) return null;
  return {title: act.title, steps: steps.map(s => ({id: s.id, title: s.title, done: s.done, open: s.open, focus: s.id === task.id, result: s.result || null}))};
}

/** The last story line of the diary — what to show when nothing is open (a recap instead of «nothing to do»). */
export function recapOf(diary) {
  for (let i = (diary || []).length - 1; i >= 0; i--) {
    const d = diary[i];
    if (d.insight?.text) return String(d.insight.text); // the next action, when the scenario gave one
    if (['message', 'task', 'ask', 'talk'].includes(d.kind) && String(d.text || '').trim()) return String(d.text);
  }
  return '';
}

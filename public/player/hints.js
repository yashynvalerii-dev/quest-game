// D-067: «обратить внимание на вкладку» — the scenario's tabHint(tab) leaves a dot on a tab (the dot badge of iOS /
// Material navigation: «something new here», no number) until the player opens it; the tab glows once when the hint
// appears. The dot lives in the save (the engine); the glow is the screen's only: after a reload the dot stays and
// the glow does not repeat (what was in the save at the first paint is «already known»).

/** Tabs the scenario may point at with tabHint («Сейчас» has its own counter, D-055). */
export const HINT_TABS = Object.freeze(['map', 'bag', 'quests', 'diary']);
/** How long the one glow lasts (ms) — the CSS animation of .ph-tabs .is-hint-glow has the same length. */
export const GLOW_MS = 1600;

/**
 * One paint's step. state — from the last step (null on a fresh screen or after a reload); hints — the view's tabHints;
 * now — ms. → {state, glow: {tab: ms since the glow began}} (glow only for hints that appeared while the screen was open).
 */
export function hintStep(state, hints, now) {
  const list = (hints || []).map(String);
  if (!state) return {state: {known: list, since: {}}, glow: {}};
  const since = {};
  for (const k of list) {
    const t0 = state.known.includes(k) ? state.since[k] : now; // a new hint starts its glow now
    if (t0 !== undefined && now - t0 < GLOW_MS) since[k] = t0;
  }
  return {state: {known: list, since}, glow: Object.fromEntries(Object.entries(since).map(([k, t0]) => [k, now - t0]))};
}

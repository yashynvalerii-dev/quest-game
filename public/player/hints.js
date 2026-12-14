// D-067: «обратить внимание на вкладку» — the scenario's tabHint(tab, style) leaves a dot on a tab (the dot badge of
// iOS / Material navigation: «something new here», no number) until the player opens it; the tab glows once when the
// hint appears and the dot breathes for a few seconds, then stays still (WCAG 2.2.2: motion longer than 5 s must stop;
// 2.3.1: a slow breath, never a flash). The dot lives in the save (the engine); glow and breath are the screen's only:
// after a reload the dot stays still (what was in the save at the first paint is «already known»).

/** Tabs the scenario may point at with tabHint («Сейчас» has its own counter, D-055). */
export const HINT_TABS = Object.freeze(['map', 'bag', 'quests', 'diary']);
/**
 * Named styles of the hint (D-067 addendum, owner 2026-12-13 — the first entries of the quest's style table, D-068):
 * normal — blue, «something new»; urgent — orange, «hurry»; quiet — a still dot, no glow. Red is not given: it means
 * «error / locked» in the game. Russian names are accepted too.
 */
export const HINT_STYLES = Object.freeze(['normal', 'urgent', 'quiet']);
const HINT_ALIASES = Object.freeze({обычно: 'normal', срочно: 'urgent', тихо: 'quiet'});
/** → a style of HINT_STYLES, or null if unknown (undefined / '' → normal). */
export function hintStyle(style) {
  if (style == null || style === '') return 'normal';
  const s = String(style).trim().toLowerCase();
  return HINT_STYLES.includes(s) ? s : HINT_ALIASES[s] ?? null;
}
/** How long the one glow lasts (ms) — the CSS animation of .ph-tabs .is-hint-glow has the same length. */
export const GLOW_MS = 1600;
/** How long a new mark breathes before it stays still (ms) — the CSS iteration counts give the same (≈ 9–13 s). */
export const BREATH_MS = 13000;

/**
 * One paint's step. state — from the last step (null on a fresh screen or after a reload); hints — the view's tabHints;
 * now — ms. → {state, glow: {tab: ms since the hint appeared, < GLOW_MS}, age: {tab: ms since it appeared, < BREATH_MS}}
 * (both only for hints that appeared while the screen was open: the screen continues the animations from there).
 */
export function hintStep(state, hints, now, ids = null) {
  // ids — «tab@time» of each hint (view.tabHintIds): the same tab hinted anew (a reset, a new run) is a new hint
  const list = (ids || hints || []).map(String);
  if (!state) return {state: {known: list, since: {}}, glow: {}, age: {}};
  const since = {};
  for (const k of list) {
    const t0 = state.known.includes(k) ? state.since[k] : now; // a new hint starts now
    if (t0 !== undefined && now - t0 < BREATH_MS) since[k] = t0;
  }
  const age = Object.fromEntries(Object.entries(since).map(([k, t0]) => [k, now - t0]));
  const tab = id => id.split('@')[0];
  const byTab = o => Object.fromEntries(Object.entries(o).map(([id, v]) => [tab(id), v]));
  return {state: {known: list, since}, glow: byTab(Object.fromEntries(Object.entries(age).filter(([, ms]) => ms < GLOW_MS))), age: byTab(age)};
}

/** The counter on «Сейчас» (D-055) breathes the same few seconds from its last rise: → {since}; age = now - since. */
export function badgeBreath(prev, count, added, now) {
  if (!count) return {since: null};
  return {since: added || prev?.since == null ? now : prev.since};
}

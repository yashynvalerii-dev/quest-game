// Mini-games (owner 2026-12-07, D-024/D-025): a module with the contract «start with parameters → result», as in the
// industry (Among Us tasks, Fallout hacking, Professor Layton): the game opens a puzzle over the screen and hears how
// it ended — «solved», «gaveup» (the player gave up) or «stopped» (the scenario closed it). The puzzle types come from
// free libraries (docs/MINIGAMES.md); the first — Simon Tatham's Portable Puzzle Collection (MIT), built to
// WebAssembly from the pinned upstream (tools/puzzles), drawn in public/minigame/tatham.html.
// A puzzle of the collection is set by its parameters (size, options) and a random seed: the seed comes from the
// game's own luck, so the lab and a replay show the same puzzle (as the game ID of the collection).

/** kind → {lib, puzzle, params (default), presets} — presets are the collection's own «Type» menu entries. */
export const MINIGAMES = Object.freeze({
  net: {lib: 'tatham', puzzle: 'net', params: '5x5', presets: ['3x3', '5x5', '7x7', '9x9', '5x5w', '7x7w'],
    // role → {palette index: factor}: net.c derives the tile border (×0.5) and locked tiles (×0.75) from the background
    colours: {bg: {0: 1, 2: 0.5, 1: 0.75}, wire: {3: 1}, lit: {5: 1}}},
});
/** The colour roles a scenarist sets (D-050): background, lines, the «live» part; each kind maps them to its palette. */
export const MINIGAME_COLOURS = Object.freeze(['bg', 'wire', 'lit']);
const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColour = v => typeof v === 'string' && HEX.test(v);
/** A mini-game of the quest's list (D-050, a data asset): its kind, difficulty, title, rules and colours by id. */
export const presetOf = (quest, id) => (Array.isArray(quest?.minigames) ? quest.minigames : []).find(m => m.id === String(id)) || null;
export const MINIGAME_RESULTS = Object.freeze(['solved', 'gaveup', 'stopped', 'left']);
// D-062: leaving the zone during a mini-game — allowed (as before), closed at once, or a warning with a countdown
// («return to the combat area» of Battlefield / Call of Duty); the text and the seconds are the scenarist's
export const LEAVE_MODES = Object.freeze(['allow', 'close', 'warn']);
export const LEAVE_LIMITS = Object.freeze({text: 300, seconds: [3, 600], defaultSeconds: 20});

/** The leave rule of one run: the call's options win over the mini-game's list entry; null when leaving is allowed. */
export function leaveRule(preset, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const mode = String(o.leave ?? preset?.leave ?? 'allow');
  if (!LEAVE_MODES.includes(mode)) throw new Error(`minigame: leave must be ${LEAVE_MODES.join(' / ')}`);
  if (mode === 'allow') return null;
  const sec = Number(o.seconds ?? preset?.leaveSeconds ?? LEAVE_LIMITS.defaultSeconds);
  if (!Number.isFinite(sec) || sec < LEAVE_LIMITS.seconds[0] || sec > LEAVE_LIMITS.seconds[1]) throw new Error(`minigame: seconds ${LEAVE_LIMITS.seconds.join('…')}`);
  const text = String(o.text ?? preset?.leaveText ?? '').trim().slice(0, LEAVE_LIMITS.text);
  return {mode, seconds: Math.round(sec), ...(text ? {text} : {})};
}
export const MINIGAME_LIMITS = Object.freeze({name: 40, params: 60, save: 20000});

/** D-050 доп. (owner 14.12): the look of one launch from the script — colours, title, rules over the quest's card (a
 *  per-instance override over a data asset, as Unity's MaterialPropertyBlock / Unreal's Dynamic Material Instance).
 *  Unnamed fields stay as the card has them. A bad colour is an error the lab shows. → {colours?, title?, rules?} or null. */
export function lookOverride(opts) {
  if (!opts || typeof opts !== 'object') return null;
  const out = {};
  if (opts.colours != null) {
    if (typeof opts.colours !== 'object') throw new Error(`minigame: colours {${MINIGAME_COLOURS.join(', ')}}`);
    const c = {};
    for (const [k, v] of Object.entries(opts.colours)) {
      if (!MINIGAME_COLOURS.includes(k)) throw new Error(`minigame: no colour «${k}» (${MINIGAME_COLOURS.join(' / ')})`);
      if (v == null || v === '') continue;
      if (!isHexColour(String(v))) throw new Error(`minigame: colour ${k} must be #rrggbb, not «${String(v).slice(0, 20)}»`);
      c[k] = String(v).toLowerCase();
    }
    if (Object.keys(c).length) out.colours = c;
  }
  if (opts.title != null && String(opts.title).trim()) out.title = String(opts.title).trim().slice(0, LOOK_LIMITS.title);
  if (opts.rules != null && String(opts.rules).trim()) out.rules = String(opts.rules).trim().slice(0, LOOK_LIMITS.rules);
  return Object.keys(out).length ? out : null;
}
export const LOOK_LIMITS = Object.freeze({title: 120, rules: 2000});

/** Parameters of the collection: letters, digits, «.» (e.g. «7x7w», «5x5b0.3») — never a game ID with a solution. */
export function cleanParams(kind, params) {
  const p = String(params ?? '').trim() || MINIGAMES[kind]?.params || '';
  if (!/^[A-Za-z0-9.]{1,60}$/.test(p)) throw new Error(`minigame: bad parameters «${p.slice(0, 60)}»`);
  return p;
}

const scale = (hex, f) => [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
/** The address of the puzzle page for a running mini-game (relative to the site root). */
export function minigameUrl(mini) {
  const m = MINIGAMES[mini.kind];
  if (!m) return null;
  // colours: the collection's own palette override (<PUZZLE>_COLOUR_<n>, midend.c) — «index:rrggbb» pairs
  const col = MINIGAME_COLOURS.filter(r => isHexColour(mini.colours?.[r]) && m.colours?.[r])
    .flatMap(r => Object.entries(m.colours[r]).map(([i, f]) => `${i}:${scale(mini.colours[r], f)}`)).join(',');
  return `minigame/${m.lib}.html?puzzle=${m.puzzle}${col ? `&col=${col}` : ''}#${encodeURIComponent(`${mini.params}#${mini.seed}`)}`;
}

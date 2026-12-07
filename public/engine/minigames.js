// Mini-games (owner 2026-12-07, D-024/D-025): a module with the contract «start with parameters → result», as in the
// industry (Among Us tasks, Fallout hacking, Professor Layton): the game opens a puzzle over the screen and hears how
// it ended — «solved», «gaveup» (the player gave up) or «stopped» (the scenario closed it). The puzzle types come from
// free libraries (docs/MINIGAMES.md); the first — Simon Tatham's Portable Puzzle Collection (MIT), built to
// WebAssembly from the pinned upstream (tools/puzzles), drawn in public/minigame/tatham.html.
// A puzzle of the collection is set by its parameters (size, options) and a random seed: the seed comes from the
// game's own luck, so the lab and a replay show the same puzzle (as the game ID of the collection).

/** kind → {lib, puzzle, params (default), presets} — presets are the collection's own «Type» menu entries. */
export const MINIGAMES = Object.freeze({
  net: {lib: 'tatham', puzzle: 'net', params: '5x5', presets: ['3x3', '5x5', '7x7', '9x9', '5x5w', '7x7w']},
});
export const MINIGAME_RESULTS = Object.freeze(['solved', 'gaveup', 'stopped']);
export const MINIGAME_LIMITS = Object.freeze({name: 40, params: 60, save: 20000});

/** Parameters of the collection: letters, digits, «.» (e.g. «7x7w», «5x5b0.3») — never a game ID with a solution. */
export function cleanParams(kind, params) {
  const p = String(params ?? '').trim() || MINIGAMES[kind]?.params || '';
  if (!/^[A-Za-z0-9.]{1,60}$/.test(p)) throw new Error(`minigame: bad parameters «${p.slice(0, 60)}»`);
  return p;
}

/** The address of the puzzle page for a running mini-game (relative to the site root). */
export function minigameUrl(mini) {
  const m = MINIGAMES[mini.kind];
  if (!m) return null;
  return `minigame/${m.lib}.html?puzzle=${m.puzzle}#${encodeURIComponent(`${mini.params}#${mini.seed}`)}`;
}

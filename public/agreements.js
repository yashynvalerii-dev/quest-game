// Formal agreements of the test stage (owner 14.12 20:30, D-083): a player and an organizer tick their boxes before the
// game; the version and the time are kept on this phone and named in the field report. The real legal texts come with
// the paid server, the store apps and the first outside players (D-027: a lawyer first).
export const AGREEMENT_VERSION = 'test-2'; // test-2 (D-089): the player's box says the report goes to the developer
const KEY = kind => `qg.agreement.${kind}`;

/** {v, at} of this phone's acceptance of the current version, or null. */
export function accepted(kind, storage = globalThis.localStorage) {
  try { const a = JSON.parse(storage?.getItem(KEY(kind)) || 'null'); return a?.v === AGREEMENT_VERSION ? a : null; } catch { return null; }
}
export function accept(kind, storage = globalThis.localStorage, at = Date.now()) {
  const a = {v: AGREEMENT_VERSION, at};
  try { storage?.setItem(KEY(kind), JSON.stringify(a)); } catch { /* private mode: asked again next time */ }
  return a;
}
/** The boxes of a kind: «player» (before joining a game), «organizer» (before starting one). */
export const AGREEMENT_BOXES = Object.freeze({player: ['test', 'safety'], organizer: ['test', 'places']});

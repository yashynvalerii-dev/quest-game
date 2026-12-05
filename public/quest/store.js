// Firestore refuses arrays directly inside arrays ("Nested arrays are not supported") — and a contour place keeps
// its shape as [[lat, lon], …] (line) or [[[lat, lon], …], …] (area). Scenario department 2026-11-29: saving a
// quest with a contour failed with invalid-argument. So for storage every array that sits directly in an array is
// wrapped in {_: [...]}, and unwrapped on reading; the quest format itself stays as it is. Pure; tests/store.test.mjs.

const isWrap = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && Array.isArray(v._);

/** quest (format v2) → data Firestore accepts. */
export function toStore(value) {
  if (Array.isArray(value)) return value.map(x => (Array.isArray(x) ? {_: toStore(x)} : toStore(x)));
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toStore(v)]));
  return value;
}

/** Firestore data → the quest as it was saved (data saved before this change has no wraps — returned as is). */
export function fromStore(value) {
  if (Array.isArray(value)) return value.map(x => (isWrap(x) ? fromStore(x._) : fromStore(x)));
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromStore(v)]));
  return value;
}

// Firestore also refuses data nested deeper than 20 levels (scenario department QER-006, 2026-12-02): Blockly keeps
// blocks as a chain «block → next → block → inputs → …», so «if» inside a timer handler inside a loop goes past it.
// The blocks of a quest script and of a library recipe are stored as one JSON string: {json: "…"} (still a map, so
// the rules stay as they are). Old documents with plain blocks are read as they are.
export const packBlocks = blocks => (blocks && typeof blocks === 'object' && typeof blocks.json !== 'string' ? {json: JSON.stringify(blocks)} : blocks);
export function unpackBlocks(blocks) {
  if (blocks && typeof blocks === 'object' && typeof blocks.json === 'string' && Object.keys(blocks).length === 1) {
    try { return JSON.parse(blocks.json); } catch { return null; }
  }
  return blocks;
}
/** A quest for Firestore: blocks packed, nested arrays wrapped. */
export function questToStore(quest) {
  const q = JSON.parse(JSON.stringify(quest));
  if (q.script?.blocks) q.script.blocks = packBlocks(q.script.blocks);
  return toStore(q);
}
export function questFromStore(data) {
  const q = fromStore(data);
  if (q.script?.blocks) q.script.blocks = unpackBlocks(q.script.blocks);
  return q;
}
export function recipeToStore(recipe) {
  const r = JSON.parse(JSON.stringify(recipe));
  r.blocks = packBlocks(r.blocks);
  return toStore(r);
}
export function recipeFromStore(data) {
  const r = fromStore(data);
  r.blocks = unpackBlocks(r.blocks);
  return r;
}

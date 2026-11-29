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

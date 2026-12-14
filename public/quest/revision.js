// The revision of a scenario (owner 2026-12-14, field test 2: a phone played yesterday's copy and nobody could see it).
// A content hash, as build ids / commit hashes are: the same scenario → the same short code on any machine, whatever
// order the cloud stores its keys in (canonical JSON: keys sorted). FNV-1a 32-bit, base 36 — short enough to read aloud.

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** The scenario's revision: «r» + 6 characters; the publishing stamp (publish) is not part of it. */
export function revisionOf(quest) {
  const {publish, ...q} = quest || {};
  let h = 0x811c9dc5;
  const s = canonical(q);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `r${h.toString(36).padStart(7, '0').slice(-6)}`;
}

/** The quest as it goes into a game: with its stamp {rev, at} (what the phone shows and the report names). */
export function stamped(quest, at = Date.now()) {
  const {publish, ...q} = quest || {};
  return {...q, publish: {rev: revisionOf(q), at}};
}

/** A game's copy → {quest, publish} (publish null for games launched before revisions). */
export function unstamp(copy) {
  if (!copy || typeof copy !== 'object') return {quest: copy ?? null, publish: null};
  const {publish, ...quest} = copy;
  return {quest, publish: publish && typeof publish.rev === 'string' ? {rev: publish.rev, at: Number(publish.at) || null} : null};
}

// Quest format v2 (docs/SCENARIO_FORMAT_V2.md, approved 2026-11-19): defaults, migration from v1, small helpers.
// Pure module — the engine, the lab, the constructor and the tests share it.

export const FORMAT = 'quest-game/scenario';
export const FORMAT_VERSION_V2 = 2;

export const SETTINGS_DEFAULTS = Object.freeze({
  mode: 'event', scoring: 'fixed', entry: ['code'], contact: '',
  teams: Object.freeze({mode: 'solo'}), race: 'none', start: 'together', end: Object.freeze({rule: 'atTime', warnMin: 15}),
});
export const GPS_DEFAULTS = Object.freeze({radiusM: 30, playerRadiusM: 30, exitBufferPct: 15, confirm: 'Отметиться'});

/** Settings with defaults filled in (a quest may store only what differs). */
export function settingsOf(quest) {
  const s = quest?.settings || {};
  return {...SETTINGS_DEFAULTS, ...s, teams: {...SETTINGS_DEFAULTS.teams, ...(s.teams || {})}, end: {...SETTINGS_DEFAULTS.end, ...(s.end || {})}};
}

// The playable-copy check lives with the validator (public/quest/format.js): one source for editor, lab and engine.
export {toV2} from '../quest/format.js';

/**
 * What a player typed vs. what is on the sign (owner 2026-11-19): ignore case, spaces, ё/е and dashes.
 * Letters and digits stay as they are; look-alikes are not "fixed".
 */
export function normalizeAnswer(value) {
  return String(value ?? '').toLowerCase().replaceAll('ё', 'е').replace(/[\s\-‐-―_]+/g, '').normalize('NFC');
}

export const nodeOf = (quest, id) => quest.nodes.find(n => n.id === id) || null;
export const edgesFrom = (quest, id) => (quest.edges || []).filter(e => e.from === id);

/** '15m' / '90s' / '2h' / number of minutes → milliseconds; anything else → null. */
export function durationMs(v) {
  if (Number.isFinite(v)) return v * 60000;
  const m = /^(\d+(?:\.\d+)?)\s*(s|m|h)$/.exec(String(v ?? '').trim());
  if (!m) return null;
  return Number(m[1]) * {s: 1000, m: 60000, h: 3600000}[m[2]];
}

/** Metres between two {lat, lon} (haversine). */
export function distanceM(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

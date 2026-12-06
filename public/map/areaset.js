// Менеджер участков (owner «Согласен» 2026-12-06 08:51; scenarist letter 2026-12-01 20:14, minimal variant):
// a quest connects the Broker areas it plays on (settings.areas) and loads only them; the Broker catalogue is
// browsed by metadata (no objects loaded just for the list). Disconnecting removes nothing at Broker.
// Pure helpers; tests/areaset.test.mjs.

export const AREA_LIMIT = 20; // connected areas per quest

export const connectedIds = quest => (Array.isArray(quest?.settings?.areas) ? quest.settings.areas.filter(x => typeof x === 'string') : []);

/** The quest with the area connected (or disconnected) — a new object; settings.areas keeps the order of connecting. */
export function withArea(quest, id, on = true) {
  const now = connectedIds(quest);
  const next = on ? (now.includes(id) || now.length >= AREA_LIMIT ? now : [...now, id]) : now.filter(x => x !== id);
  return {...quest, settings: {...(quest.settings || {}), areas: next}};
}

/** km² of a bbox (good enough for a card: equirectangular). */
export function bboxKm2(b) {
  if (!b) return 0;
  const lat = (b.south + b.north) / 2 * Math.PI / 180;
  const km2 = (b.north - b.south) * 111.32 * (b.east - b.west) * 111.32 * Math.cos(lat);
  return Math.round(Math.abs(km2) * 100) / 100;
}

/** The catalogue filtered by a query over the id, Broker's name and the organizer's own name; connected ones first. */
export function searchAreas(list, query, {aliases = {}, connected = []} = {}) {
  const q = String(query || '').trim().toLowerCase();
  const hit = a => !q || [a.id, a.name, aliases[a.id]].some(s => String(s || '').toLowerCase().includes(q));
  const rank = a => (connected.includes(a.id) ? 0 : 1);
  return list.filter(hit).sort((a, b) => rank(a) - rank(b) || String(aliases[a.id] || a.name || a.id).localeCompare(String(aliases[b.id] || b.name || b.id), 'ru'));
}

/** Which connected area holds a point (the lab starts there). */
export function areaAt(list, p) {
  if (!Number.isFinite(p?.lat)) return null;
  return list.find(a => p.lat >= a.bbox.south && p.lat <= a.bbox.north && p.lon >= a.bbox.west && p.lon <= a.bbox.east) || null;
}

// Navigation to a goal (owner 2026-12-06: «берём проверенное решение и делаем всё сами — готовых библиотек нет»).
// Game-design patterns of GPS games: an arrow with metres (Wherigo, geocaching), «горячо-холодно», a detector that
// beeps faster near the goal (STALKER, Radar Fox), a quest marker on the map — exact or as an area (Skyrim / Pokémon Go).
// Pure: the engine keeps the mode, the phone draws it (the compass and the beeps live on the phone).
import {distanceM} from './v2.js';
import {zoneDistance, byContour} from './arrival.js';

export const NAV_MODES = Object.freeze(['arrow', 'hotcold', 'detector']);
export const NAV_MARKERS = Object.freeze(['none', 'exact', 'area']);
/** «горячо» … «холодно» by metres to the goal's edge */
export const NAV_LEVELS = Object.freeze([['hot', 15], ['warm', 50], ['cool', 150], ['cold', Infinity]]);
export const TREND_M = 3; // a step closer / farther counts from 3 m

export const navLevel = d => NAV_LEVELS.find(([, m]) => d <= m)[0];

/** Metres from a point to a goal's place: to the edge of a circle, to the object (0 inside an area). */
export function goalDistance(place, pt) {
  if (!place || !pt) return null;
  if (byContour(place)) return Math.max(0, zoneDistance(place, pt));
  return Math.max(0, distanceM(pt, place) - (Number(place.radiusM) || 0));
}

/** The compass bearing (0 = north, clockwise) from a to b. */
export function bearingDeg(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}

/** The centre of a place (a contour: the middle of its first ring / line). */
export function centreOf(place) {
  if (!byContour(place)) return {lat: place.lat, lon: place.lon};
  const pts = place.shape.type === 'area' ? place.shape.rings[0] : place.shape.path;
  const n = pts.length || 1;
  return {lat: pts.reduce((s, p) => s + p[0], 0) / n, lon: pts.reduce((s, p) => s + p[1], 0) / n};
}

/** A marker «примерно»: a circle that holds the goal but does not sit on it (shifted the same way every time). */
export function areaMarker(place, key) {
  const c = centreOf(place);
  let h = 2166136261; for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const angle = ((h >>> 0) % 360) * Math.PI / 180;
  const radiusM = 60, shiftM = 25;
  const dLat = (shiftM * Math.cos(angle)) / 111320;
  const dLon = (shiftM * Math.sin(angle)) / (111320 * Math.cos(c.lat * Math.PI / 180));
  return {lat: c.lat + dLat, lon: c.lon + dLon, radiusM};
}

/** The detector's pause between beeps, ms: faster near the goal. */
export function beepMs(d) {
  if (!Number.isFinite(d)) return null;
  return Math.round(Math.max(250, Math.min(3000, 250 + d * 12)));
}

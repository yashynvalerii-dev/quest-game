// Navigation to a goal (owner 2026-12-06: «берём проверенное решение и делаем всё сами — готовых библиотек нет»).
// Game-design patterns of GPS games: an arrow with metres (Wherigo, geocaching), «горячо-холодно», a detector that
// beeps faster near the goal (STALKER, Radar Fox), a quest marker on the map — exact or as an area (Skyrim / Pokémon Go).
// Pure: the engine keeps the mode, the phone draws it (the compass and the beeps live on the phone).
import {distanceM} from './v2.js';
import {zoneDistance, byContour} from './arrival.js';
import Geohash from '../vendor/latlon-geohash/latlon-geohash.js';

export const NAV_MODES = Object.freeze(['arrow', 'hotcold', 'detector']);
export const NAV_MARKERS = Object.freeze(['none', 'exact', 'area', 'cells']);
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

// ── «Район поиска секторами» (owner 2027-01-01, D-115) ──────────────────────────────────────────────────────────────
// A goal that is not a point is shown as Geohash sectors that cover its figure with the 15 m margin: the way military
// maps name a square, and the search areas of Red Dead Redemption / GTA — never centred on the goal (at least two
// sectors, the second picked by the game's seed). The arrow leads to the sectors' centre and goes out inside them;
// the place opens only when the player crosses its own figure. Reading: «лист u1pf · сектор 4mm» as on the grid (D-105).
export const SECTOR_MARGIN_M = 15;
export const SECTOR_MAX = 9; // up to a 3 × 3 block: a cell is not square (GH7 ≈ 150 m tall, ≈ 95 m wide at 51° N) and the grid does not follow the place
export const SECTOR_LEVELS = Object.freeze([8, 7, 6]);
export const SECTOR_SHEET = 4;

/** The box of a place: a circle with its radius, a contour by its points. */
export function placeBox(place) {
  if (byContour(place)) {
    const pts = place.shape.type === 'area' ? place.shape.rings.flat() : place.shape.path;
    return {south: Math.min(...pts.map(p => p[0])), north: Math.max(...pts.map(p => p[0])), west: Math.min(...pts.map(p => p[1])), east: Math.max(...pts.map(p => p[1]))};
  }
  const r = Number(place.radiusM) || 0, dLat = r / 110540, dLon = r / (111320 * Math.cos(place.lat * Math.PI / 180));
  return {south: place.lat - dLat, north: place.lat + dLat, west: place.lon - dLon, east: place.lon + dLon};
}
function grow(box, m) {
  const dLat = m / 110540, dLon = m / (111320 * Math.cos(((box.south + box.north) / 2) * Math.PI / 180));
  return {south: box.south - dLat, north: box.north + dLat, west: box.west - dLon, east: box.east + dLon};
}
/** The Geohash cells of one level that cover a box, row by row (null when more than `max`). */
function cover(box, level, max) {
  const cells = [];
  let row = Geohash.encode(box.south, box.west, level);
  for (let guard = 0; guard < 50; guard++) {
    let cell = row;
    for (let g2 = 0; g2 < 50; g2++) {
      cells.push(cell); if (cells.length > max) return null;
      if (Geohash.bounds(cell).ne.lon >= box.east) break;
      cell = Geohash.adjacent(cell, 'e');
    }
    if (Geohash.bounds(row).ne.lat >= box.north) return cells;
    row = Geohash.adjacent(row, 'n');
  }
  return null;
}
function hash(key) { let h = 2166136261; for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
/**
 * The sectors of a search area → {level, cells, sheets, centre}: the finest level where 2…9 cells hold the place with
 * the margin; a single cell gets a neighbour picked by the key (the same for one game, another in another game).
 */
export function sectorCover(place, key = '') {
  const box = grow(placeBox(place), SECTOR_MARGIN_M);
  let level = SECTOR_LEVELS[SECTOR_LEVELS.length - 1], cells = null;
  for (const l of SECTOR_LEVELS) { const c = cover(box, l, SECTOR_MAX); if (c) { level = l; cells = c; break; } }
  cells ??= [Geohash.encode((box.south + box.north) / 2, (box.west + box.east) / 2, level)];
  if (cells.length === 1) cells.push(Geohash.adjacent(cells[0], ['n', 's', 'e', 'w'][hash(key) % 4]));
  const bs = cells.map(c => Geohash.bounds(c));
  const centre = {lat: (Math.min(...bs.map(b => b.sw.lat)) + Math.max(...bs.map(b => b.ne.lat))) / 2,
    lon: (Math.min(...bs.map(b => b.sw.lon)) + Math.max(...bs.map(b => b.ne.lon))) / 2};
  return {level, cells, sheets: [...new Set(cells.map(c => c.slice(0, SECTOR_SHEET)))], centre};
}
/** Metres from a point to the nearest of the cells (0 inside one). */
export function sectorDistance(cells, pt) {
  let best = Infinity;
  for (const c of cells) {
    const b = Geohash.bounds(c);
    const lat = Math.min(Math.max(pt.lat, b.sw.lat), b.ne.lat), lon = Math.min(Math.max(pt.lon, b.sw.lon), b.ne.lon);
    best = Math.min(best, lat === pt.lat && lon === pt.lon ? 0 : distanceM(pt, {lat, lon}));
  }
  return best;
}
/** Sectors named in words at most; more — «6 секторов», the map shows them (owner 2027-01-01: the list did not fit). */
export const SECTOR_WORDS_MAX = 3;
const plural = n => (n % 10 === 1 && n % 100 !== 11 ? 'сектор' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'сектора' : 'секторов');
/** «лист u1pf · сектора 4mm, 4mq» / «лист u1pf · 6 секторов» — the words of a search area (both sheets on a sheet's edge). */
export function sectorWords(cells) {
  const bySheet = new Map();
  for (const c of cells) { const s = c.slice(0, SECTOR_SHEET); if (!bySheet.has(s)) bySheet.set(s, []); bySheet.get(s).push(c.slice(SECTOR_SHEET)); }
  return [...bySheet].map(([s, list]) => `лист ${s} · ${list.length > SECTOR_WORDS_MAX ? `${list.length} ${plural(list.length)}` : `${plural(list.length)} ${list.join(', ')}`}`).join('; ');
}

import {THEMES} from './theme.js';
import {TRAIL_DEFAULTS, cleanTrail} from './trail.js';
import {GRID_DEFAULTS, cleanGrid} from './grid.js';
import {byContour, zoneRadius} from '../engine/arrival.js';
import {zoneOutline} from '../engine/shape.js';

// What the player's map shows (owner 2026-11-28, Э2 step 3) — pure, tested in tests/playermap.test.mjs.
// Current tasks by their «по пути видно» setting: only 'map-point' puts the place on the map ('text' and 'distance'
// keep it secret); done tasks with a place — grey. Settings: layers and size, kept on
// the phone.

/** → [{id, title, place, status: 'active'|'done'}] */
export function playerPlaces(quest, view, state) {
  const out = [];
  const seen = new Set();
  for (const it of view?.items || []) {
    if (it.kind !== 'task' || it.show !== 'map-point' || !Number.isFinite(it.place?.lat)) continue;
    out.push({id: it.id, title: it.title, place: it.place, status: 'active'});
    seen.add(it.id);
  }
  for (const n of quest?.nodes || []) {
    if (n.type !== 'task' || seen.has(n.id) || !state?.done?.[n.id] || !Number.isFinite(n.place?.lat)) continue;
    // a done task shows only if the player could see its place (it was on the map); others stay secret
    if ((n.show?.mode || 'text') !== 'map-point') continue;
    out.push({id: n.id, title: n.title || '', place: n.place, status: 'done'});
  }
  return out;
}

export const SIZES = Object.freeze({small: 0.85, normal: 1, large: 1.3});
/** How the player's facing is drawn (owner 2026-12-14): a nose on the marker (as before D-063), the beam of Google /
 *  Apple Maps, a thin line; and the marker's colour. */
export const ME_DIRS = Object.freeze(['nose', 'beam', 'line']);
export const ME_COLOURS = Object.freeze({blue: '#1c7ed6', orange: '#e8590c', green: '#2f9e44', violet: '#7048e8'});
const KEY = 'qg.player.map';
// D-063: the gear menu of the map (as «Map settings» of Organic Maps, «Configure screen» of OsmAnd)
export const MAP_BUTTONS = Object.freeze(['me', 'fit', 'marks', 'zoom', 'scale', 'edge']);
export const REFOLLOW = Object.freeze([0, 10, 30, 60]); // seconds after a hand move; 0 — never by itself
const BASES = ['osm', 'topo', 'sat', 'hybrid', 'none'];
export const MAP_DEFAULTS = Object.freeze({base: 'osm', objects: true, names: true, size: 'normal', wake: true, refollow: 0, dir: 'nose', colour: 'blue', theme: 'auto',
  buttons: Object.freeze(Object.fromEntries(MAP_BUTTONS.map(k => [k, true]))), trail: TRAIL_DEFAULTS, grid: GRID_DEFAULTS});

/** Settings of this phone. Game names and labels have no switch: always shown. */
export function loadMapSettings(storage = globalThis.localStorage) {
  let saved = null;
  try { saved = JSON.parse(storage?.getItem(KEY) || 'null'); } catch {}
  return cleanMapSettings(saved);
}

/** Checked settings: unknown values fall back to the defaults; the old {osm: false} means «no picture». */
export function cleanMapSettings(saved) {
  const o = saved && typeof saved === 'object' ? saved : {};
  const s = {...MAP_DEFAULTS, buttons: {...MAP_DEFAULTS.buttons}, trail: cleanTrail(o.trail), grid: cleanGrid(o.grid)};
  s.base = BASES.includes(o.base) ? o.base : o.osm === false ? 'none' : MAP_DEFAULTS.base;
  for (const k of ['objects', 'names', 'wake']) if (typeof o[k] === 'boolean') s[k] = o[k];
  if (Object.hasOwn(SIZES, o.size)) s.size = o.size;
  if (ME_DIRS.includes(o.dir)) s.dir = o.dir;
  if (Object.hasOwn(ME_COLOURS, o.colour)) s.colour = o.colour;
  if (THEMES.includes(o.theme)) s.theme = o.theme;
  if (REFOLLOW.includes(o.refollow)) s.refollow = o.refollow;
  for (const k of MAP_BUTTONS) if (typeof o.buttons?.[k] === 'boolean') s.buttons[k] = o.buttons[k];
  // with no picture and no objects nothing is left to walk by: our map comes back
  if (s.base === 'none' && !s.objects) s.objects = true;
  return s;
}

export function saveMapSettings(settings, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(settings)); } catch {}
}

/**
 * The figures of one place on the player's map — the same geometry as the studio, the lab and the engine (owner
 * 2026-12-13: the GPS margin is shown everywhere a place is). → [{role: 'place'|'margin', kind: 'polygon'|'line'|'circle',
 * rings? | path? | centre + radiusM?}]: the place itself (a contour or a circle) and the dashed line where «inside»
 * starts (contour + playerRadiusM, or the circle's radiusM + playerRadiusM); no margin line when there is no margin.
 */
export function placeShapes(place) {
  if (!place) return [];
  const margin = zoneRadius(place);
  if (byContour(place)) {
    const sh = place.shape;
    const own = sh.type === 'area' ? {role: 'place', kind: 'polygon', rings: sh.rings} : {role: 'place', kind: 'line', path: sh.path};
    return margin > 0 ? [own, {role: 'margin', kind: 'line', path: zoneOutline(sh, margin)}] : [own];
  }
  if (!Number.isFinite(place.lat)) return [];
  const centre = [place.lat, place.lon];
  const own = {role: 'place', kind: 'circle', centre, radiusM: Number(place.radiusM) || 20};
  return Number(place.playerRadiusM) > 0 ? [own, {role: 'margin', kind: 'circle', centre, radiusM: margin}] : [own];
}

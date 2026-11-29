// qg map (Node-RED side, owner 2026-11-22: the quest is built in Node-RED, the map is a web-worldmap tab).
// Pure helpers, tested in quest-game/tests/nodered.test.mjs. The map modules next to this file are exact copies of
// quest-game/public (checked by the tests), so Node-RED shows the same objects and words as Quest Game.
import {buildObjects} from './map/osm.js';
import {typeText} from './map/labels.js';
import {styleFor} from './map/style.js';
import {createTileClient} from './vendor/gamegis-client.js';
import {zoneOutline, simplify, isShape} from './engine/shape.js';

export const LAYERS = Object.freeze({objects: 'Объекты Broker', selected: 'Выбрано', quest: 'Квест: '});
export const MIRRORS = Object.freeze(['https://gamegis-tiles.pages.dev/', 'https://yashynvalerii-dev.github.io/gamegis-tiles/']);
export const DEFAULT_PLACE = Object.freeze({radiusM: 30, playerRadiusM: 30, exitBufferPct: 15}); // = quest DEFAULTS

const KIND_WORD = {
  building: 'здание', water: 'вода', green: 'зелень', landuse: 'земля', paved: 'площадка', road: 'дорога', street: 'улица',
  path: 'тропа', rail: 'рельсы', waterway: 'водоток', greenline: 'зелёная линия', barrier: 'ограда', power: 'ЛЭП',
  line: 'линия', tree: 'дерево', entrance: 'вход', minor: 'точка', poi: 'место',
};

let client = null;
/** Broker's published full areas: [{id, name}]. */
export async function listAreas() {
  client ??= createTileClient({mirrors: [...MIRRORS], cacheName: 'quest-game-node-red'});
  return (await client.fullAreas()).map(a => ({id: a.id, name: a.name || a.id}));
}
/** One area → {geo: GeoJSON FeatureCollection for the worldmap overlay, view: where to look}. */
export async function loadArea(id) {
  client ??= createTileClient({mirrors: [...MIRRORS], cacheName: 'quest-game-node-red'});
  const area = await client.getFullArea(id);
  if (!area) throw new Error(`Broker has no area "${id}"`);
  return {geo: featuresOf(buildObjects(area).objects), view: viewOf(area.bbox)};
}

/** The area's box → map centre and zoom (ways crossing the area reach far out, so not "fit to all objects"). */
export function viewOf(b) {
  if (!b || !Number.isFinite(b.south)) return null;
  const spanM = Math.max(distanceM({lat: b.south, lon: b.west}, {lat: b.north, lon: b.west}), distanceM({lat: b.south, lon: b.west}, {lat: b.south, lon: b.east}));
  return {lat: round6((b.south + b.north) / 2), lon: round6((b.west + b.east) / 2), zoom: spanM < 1500 ? 16 : spanM < 3000 ? 15 : 14};
}

const lonlat = p => [p[1], p[0]];
/** Objects of buildObjects → features; properties are what the popup shows and what a click returns. */
export function featuresOf(objects) {
  const features = [];
  for (const o of objects) {
    let geometry;
    if (o.shape === 'point') geometry = {type: 'Point', coordinates: lonlat(o.latlngs)};
    else if (o.shape === 'line') geometry = {type: 'LineString', coordinates: o.latlngs.map(lonlat)};
    else if (o.type === 'relation') geometry = {type: 'Polygon', coordinates: o.latlngs.map(r => r.map(lonlat))}; // even-odd fill
    else geometry = {type: 'Polygon', coordinates: [o.latlngs.map(lonlat)]};
    features.push({type: 'Feature', geometry, properties: {
      'имя': o.tags.name || '', 'тип': typeText(o), 'вид': KIND_WORD[o.kind] || o.kind, id: o.key,
    }});
  }
  return {type: 'FeatureCollection', features};
}

/** Leaflet style function as text (web-worldmap revives it with new Function): the Quest Game look over OSM. */
export function styleSource() {
  const table = {};
  for (const [kind, word] of Object.entries(KIND_WORD)) {
    for (const shape of ['area', 'line', 'point']) table[`${shape}:${word}`] = styleFor({shape, kind}, {overlay: true});
  }
  return `function (f) { var t = ${JSON.stringify(table)}; var s = f.geometry.type === 'Point' ? 'point' : f.geometry.type === 'LineString' ? 'line' : 'area';
  var st = t[s + ':' + f.properties['вид']] || {color: '#8d8d8d', weight: 1}; var o = {}; for (var k in st) o[k] = st[k]; return o; }`;
}
export const POINT_SOURCE = 'function (f, latlng) { return L.circleMarker(latlng, {radius: 4}); }';
/**
 * Hover = tooltip "name — type"; click = "clickgeo" to worldmap in. No popups: in web-worldmap 5.9.2 a popup on a
 * GeoJSON overlay feature crashes its popupopen handler (no allData entry), and that exception swallows the click.
 * `ws` is the page's websocket (a global of worldmap.js).
 */
export function eachFeatureSource(overlay = LAYERS.objects) {
  return `function (f, l) { var p = f.properties || {}; l.bindTooltip((p['имя'] ? p['имя'] + ' — ' : '') + (p['тип'] || p.id || ''), {sticky: true});
  l.on('click', function () { ws.send(JSON.stringify({action: 'clickgeo', name: ${JSON.stringify(overlay)}, type: f.type, properties: p, geometry: f.geometry})); }); }`;
}

const R = 6371008.8;
export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const round6 = v => Math.round(v * 1e6) / 1e6;

/**
 * A click on an object ("clickgeo" from worldmap in) → selection for a task: centre, a radius that covers the
 * object (areas) or a small one (lines, points), its Broker id and names.
 */
export function selectionFromClick(p) {
  const g = p.geometry || {};
  const props = p.properties || {};
  let pts = [];
  if (g.type === 'Point') pts = [g.coordinates];
  else if (g.type === 'LineString') pts = g.coordinates;
  else if (g.type === 'Polygon') pts = g.coordinates[0] || [];
  else if (g.type === 'MultiPolygon') pts = g.coordinates.flatMap(poly => poly[0] || []);
  pts = pts.filter(c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map(c => ({lat: c[1], lon: c[0]}));
  if (!pts.length) return null;
  let centre;
  if (g.type === 'LineString') centre = pts[Math.floor(pts.length / 2)];
  else {
    const ring = g.type === 'Point' ? pts : pts.slice(0, -1).length ? pts.slice(0, -1) : pts;
    centre = {lat: ring.reduce((s, q) => s + q.lat, 0) / ring.length, lon: ring.reduce((s, q) => s + q.lon, 0) / ring.length};
  }
  let radiusM = 15;
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
    const far = Math.max(...pts.map(q => distanceM(centre, q)));
    radiusM = Math.min(200, Math.max(10, Math.ceil((far + 3) / 5) * 5));
  }
  // The object's form for arrival by contour (Э2): areas — all rings (even-odd), lines — the path; points have none.
  const ll = c => [round6(c[1]), round6(c[0])];
  let shape = null;
  if (g.type === 'Polygon') shape = {type: 'area', rings: g.coordinates.map(r => r.map(ll))};
  else if (g.type === 'MultiPolygon') shape = {type: 'area', rings: g.coordinates.flatMap(poly => poly.map(r => r.map(ll)))};
  else if (g.type === 'LineString') shape = {type: 'line', path: g.coordinates.map(ll)};
  shape = shape && isShape(shape) ? simplify(shape) : null;
  return {kind: 'object', brokerId: String(props.id || ''), name: String(props['имя'] || ''), type: String(props['тип'] || ''),
    lat: round6(centre.lat), lon: round6(centre.lon), radiusM, shape};
}
/** A click on an empty spot of the map. */
export function selectionFromPoint(p) {
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {kind: 'point', brokerId: '', name: '', type: '', lat: round6(lat), lon: round6(lon), radiusM: DEFAULT_PLACE.radiusM, shape: null};
}

/**
 * Node-RED block configs → what is drawn, one map layer per quest (owner 2026-11-28: several quests on one map, each
 * switched on and off by itself). A task belongs to the qg quest on its tab (z); the layer holds its zones, the
 * player names and the labels. → {quests: [{key, layer, tasks, names, labels}]}
 */
export function planFrom(configs) {
  const num = v => (v === '' || v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
  const byTab = new Map();
  const questOf = z => {
    if (!byTab.has(z)) byTab.set(z, {key: z || 'none', title: '', tasks: [], names: [], labels: []});
    return byTab.get(z);
  };
  for (const c of configs) {
    if (c.type === 'qg-quest') {
      const q = questOf(c.z);
      q.title = c.title || c.qid || q.title;
      for (const n of c.names || []) if (n.name && num(n.lat) !== undefined) q.names.push({name: n.name, lat: num(n.lat), lon: num(n.lon)});
      for (const l of c.labels || []) if (l.text && num(l.lat) !== undefined) q.labels.push({text: l.text, lat: num(l.lat), lon: num(l.lon)});
    }
    if (c.type === 'qg-task' && num(c.lat) !== undefined && num(c.lon) !== undefined) {
      const q = questOf(c.z);
      q.tasks.push({id: c.id, title: c.title || c.qid || 'задание', lat: num(c.lat), lon: num(c.lon),
        radiusM: num(c.radiusM) ?? DEFAULT_PLACE.radiusM, playerRadiusM: num(c.playerRadiusM) ?? DEFAULT_PLACE.playerRadiusM,
        hidden: Boolean(c.hidden), reserve: Boolean(c.reserve), shape: c.zone === 'circle' ? null : shapeOf(c.shape)});
      if (c.playerName) q.names.push({name: c.playerName, lat: num(c.lat), lon: num(c.lon)});
    }
  }
  const used = new Set();
  const quests = [];
  for (const q of byTab.values()) {
    if (!q.tasks.length && !q.names.length && !q.labels.length) continue;
    let layer = `${LAYERS.quest}${q.title || 'без qg quest'}`;
    for (let n = 2; used.has(layer); n += 1) layer = `${LAYERS.quest}${q.title || 'без qg quest'} (${n})`;
    used.add(layer);
    quests.push({key: q.key, layer, tasks: q.tasks, names: q.names, labels: q.labels});
  }
  return {quests};
}

/** The task's stored form (JSON text in the Node-RED block) → shape or null. */
export function shapeOf(text) {
  if (!text) return null;
  try { const s = typeof text === 'string' ? JSON.parse(text) : text; return isShape(s) ? s : null; } catch { return null; }
}


// Drawing rules (scenario department 29.11): solid line — the object or the place's radius; dashed line — the outer
// border with the GPS margin; translucent fill — the zone that counts.
//
// How (palette 0.4.5, after 0.4.0–0.4.4): every quest is a web-worldmap LAYER of named items (shapes, labels), not
// a GeoJSON overlay. The layer is created once by the page and items are replaced by name inside it, so the layer's
// checkbox and its on/off state stay the page's own — across redraws, Deploys and several open map tabs. (Overlays
// had to be deleted and re-added, and web-worldmap 5.9.2 leaves a deleted overlay on the map, loses its checkbox when
// replaced in place, and re-shows a GeoJSON item's layer.) Items that are gone are deleted by name.

const rings2 = rings => (rings.length === 2 ? [...rings, [rings[0][0], rings[0][0], rings[0][0]]] : rings); // 2 → web-worldmap draws a rectangle

/** Items (web-worldmap messages) of one quest layer: {name → item}. */
export function questItems(q) {
  const id = String(q.key).replace(/[^A-Za-z0-9]/g, '');
  const out = {};
  const put = item => { out[item.name] = {...item, layer: q.layer}; };
  q.tasks.forEach((t, i) => {
    const color = t.hidden ? '#8a6cc9' : t.reserve ? '#6f6f6f' : '#d0021b';
    const base = `qg-${id}-${i}`;
    if (t.shape) {
      const border = zoneOutline(t.shape, t.playerRadiusM);
      if (border.length) {
        put({name: `${base}-zone`, area: rings2(border), color, weight: 1.5, dashArray: '6 5', fillColor: color, fillOpacity: 0.15,
          clickable: false, tooltip: t.title});
      }
      if (t.shape.type === 'area') put({name: `${base}-object`, line: t.shape.rings, color, weight: 3, clickable: false});
      else put({name: `${base}-object`, line: t.shape.path, color, weight: 3, clickable: false});
    } else {
      put({name: `${base}-zone`, lat: t.lat, lon: t.lon, radius: t.radiusM, color, weight: 3, fillColor: color, fillOpacity: 0.15,
        clickable: false, tooltip: t.title});
      put({name: `${base}-object`, lat: t.lat, lon: t.lon, radius: t.radiusM + t.playerRadiusM, color, weight: 1.5, dashArray: '6 5',
        fill: false, fillOpacity: 0, clickable: false});
    }
    put({name: `${base}-pin`, lat: t.lat, lon: t.lon, icon: 'fa-flag', iconColor: color, label: t.title, draggable: false});
  });
  q.names.forEach((n, i) => put({name: `qg-${id}-name-${i}`, lat: n.lat, lon: n.lon, icon: 'fa-tag', iconColor: '#2f7a2c', label: n.name,
    tooltipOptions: {permanent: true, direction: 'left', offset: [-12, 0]}}));
  q.labels.forEach((l, i) => put({name: `qg-${id}-label-${i}`, lat: l.lat, lon: l.lon, icon: 'fa-info-circle', iconColor: '#3f88c5', label: l.text}));
  return out;
}

/**
 * The plan as web-worldmap messages. previous: {layer → [item names drawn before]} (kept by the runtime across
 * Deploys). → {messages, drawn}: items of every quest (replaced by name), deletions of items that are gone, and the
 * removal of layers of quests that are gone.
 */
export function planMessages(plan, previous = {}) {
  const messages = [];
  const drawn = {};
  for (const q of plan.quests) {
    const items = questItems(q);
    drawn[q.layer] = Object.keys(items);
    // Every item drawn before is deleted first, in the same message: web-worldmap MERGES a re-sent item with its old
    // properties (a circle's radius stayed on a new contour zone — owner 29.11: the dashed border showed only after
    // Deploy), and deleting also clears them.
    const before = (previous[q.layer] || []).map(name => ({name, deleted: true}));
    messages.push({payload: [...before, ...Object.values(items)]});
  }
  const goneLayers = Object.keys(previous).filter(l => !drawn[l]);
  for (const l of goneLayers) if (previous[l].length) messages.push({payload: previous[l].map(name => ({name, deleted: true}))});
  if (goneLayers.length) messages.push({payload: {command: {clearlayer: goneLayers}}});
  return {messages, drawn};
}

/** «Выбрано»: the clicked object's outline (or nothing for a spot) and a label — two named items, replaced each time. */
export function selectedItems(click, sel) {
  const g = click?.geometry;
  const ll = c => [c[1], c[0]];
  let outline = null;
  if (g?.type === 'Polygon') outline = {line: g.coordinates.map(r => r.map(ll))};
  else if (g?.type === 'MultiPolygon') outline = {line: g.coordinates.flatMap(p => p.map(r => r.map(ll)))};
  else if (g?.type === 'LineString') outline = {line: g.coordinates.map(ll)};
  const items = [{name: 'qg-selected-outline', deleted: true}, {name: 'qg-selected-label', deleted: true}]; // no merging with the last one
  if (outline) items.push({name: 'qg-selected-outline', layer: LAYERS.selected, ...outline, color: '#d0021b', weight: 4, clickable: false});
  if (sel) items.push({name: 'qg-selected-label', layer: LAYERS.selected, lat: sel.lat, lon: sel.lon, icon: 'fa-crosshairs', iconColor: '#d0021b',
    label: sel.name || sel.type || sel.brokerId || 'точка'});
  return items;
}

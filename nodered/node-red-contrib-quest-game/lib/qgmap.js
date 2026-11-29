// qg map (Node-RED side, owner 2026-11-22: the quest is built in Node-RED, the map is a web-worldmap tab).
// Pure helpers, tested in quest-game/tests/nodered.test.mjs. The map modules next to this file are exact copies of
// quest-game/public (checked by the tests), so Node-RED shows the same objects and words as Quest Game.
import {buildObjects} from './map/osm.js';
import {typeText} from './map/labels.js';
import {styleFor} from './map/style.js';
import {createTileClient} from './vendor/gamegis-client.js';
import {zonePieces, zoneOutline, simplify, isShape} from './engine/shape.js';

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

const geoRing = r => r.map(([lat, lon]) => [lon, lat]);
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// One GeoJSON overlay per quest. Drawing rules (scenario department 29.11): solid line — the object or the place's
// radius; dashed line — the outer border with the GPS margin; translucent fill — the zone that counts.
const STYLE = `function (f) { var p = f.properties || {}, c = p.color || '#d0021b';
  if (p.k === 'fill') return {stroke: false, fillColor: c, fillOpacity: 0.15, fillRule: 'nonzero'};
  if (p.k === 'outline') return {color: c, weight: 3, fill: false};
  if (p.k === 'dash' || p.k === 'ring') return {color: c, weight: 1.5, dashArray: '6 5', fill: false};
  if (p.k === 'circle') return {color: c, weight: 3, fillColor: c, fillOpacity: 0.15};
  return {}; }`;
const POINT = `function (f, ll) { var p = f.properties || {};
  if (p.k === 'circle' || p.k === 'ring') return L.circle(ll, {radius: p.r});
  return L.marker(ll, {interactive: false, keyboard: false, icon: L.divIcon({className: '', iconSize: null,
    html: '<span style="position:absolute; white-space:nowrap; transform:' + (p.k === 'name' ? 'translate(-100%,-50%) translateX(-6px)' : 'translate(4px,-50%)') +
      '; font:600 13px sans-serif; color:#222; background:rgba(255,255,255,.88); padding:1px 5px; border-radius:4px; border:1px solid ' + (p.color || '#888') + '">' + p.html + '</span>'})}); }`;
const EACH = `function (f, l) { var p = f.properties || {}; if (p.tip) l.bindTooltip(p.tip, {sticky: true}); }`;

const pt = (lat, lon, props) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lon, lat]}, properties: props});

/** A quest's layer as one GeoJSON FeatureCollection. */
export function questGeo(q) {
  const features = [];
  for (const t of q.tasks) {
    const color = t.hidden ? '#8a6cc9' : t.reserve ? '#6f6f6f' : '#d0021b';
    if (t.shape) {
      features.push({type: 'Feature', properties: {k: 'fill', color, tip: t.title},
        geometry: {type: 'MultiPolygon', coordinates: zonePieces(t.shape, t.playerRadiusM).map(r => [geoRing(r)])}});
      features.push({type: 'Feature', properties: {k: 'outline', color},
        geometry: t.shape.type === 'area' ? {type: 'MultiLineString', coordinates: t.shape.rings.map(geoRing)} : {type: 'LineString', coordinates: geoRing(t.shape.path)}});
      const border = zoneOutline(t.shape, t.playerRadiusM);
      if (border.length) features.push({type: 'Feature', properties: {k: 'dash', color}, geometry: {type: 'MultiLineString', coordinates: border.map(geoRing)}});
    } else {
      features.push(pt(t.lat, t.lon, {k: 'circle', r: t.radiusM, color, tip: t.title}));
      features.push(pt(t.lat, t.lon, {k: 'ring', r: t.radiusM + t.playerRadiusM, color}));
    }
    features.push(pt(t.lat, t.lon, {k: 'pin', color, html: `<b style="color:${color}">⚑</b> ${esc(t.title)}`}));
  }
  for (const n of q.names) features.push(pt(n.lat, n.lon, {k: 'name', color: '#2f7a2c', html: `🏷 ${esc(n.name)}`}));
  for (const l of q.labels) features.push(pt(l.lat, l.lon, {k: 'label', color: '#3f88c5', html: `ℹ ${esc(l.text)}`}));
  for (const f of features) f.properties.q = q.layer; // which quest layer — checks count what is really on the map
  return {type: 'FeatureCollection', features};
}

/**
 * The plan as web-worldmap commands. Each quest layer is deleted and added again (replacing an overlay in place
 * loses its checkbox in web-worldmap 5.9.2), with the visibility the user chose (scenario department 29.11: switched
 * off layers stayed off only until the next redraw). Layers of quests that are gone are deleted.
 */
export function planMessages(plan, previous = [], hidden = new Set()) {
  const now = plan.quests.map(q => q.layer);
  const drop = [...new Set([...previous, ...now])];
  const out = drop.length ? [{payload: {command: {map: {delete: drop}}}}] : [];
  for (const q of plan.quests) {
    out.push({payload: {command: {map: {overlay: q.layer, geojson: questGeo(q), clickable: false, visible: !hidden.has(q.layer),
      opt: {style: STYLE, pointToLayer: POINT, onEachFeature: EACH}}}}});
  }
  return out;
}

/** «Выбрано»: the object's outline (or nothing for a spot) and a label at the chosen point. */
export function selectedGeo(click, sel) {
  const features = [];
  if (click?.geometry) features.push({type: 'Feature', geometry: click.geometry, properties: {k: 'outline', color: '#d0021b'}});
  if (sel) features.push(pt(sel.lat, sel.lon, {k: 'label', color: '#d0021b', html: `⌖ ${esc(sel.name || sel.type || sel.brokerId || 'точка')}`}));
  return {type: 'FeatureCollection', features};
}
export const SELECTED_OPT = {style: STYLE, pointToLayer: POINT, onEachFeature: EACH};

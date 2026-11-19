// Quest Game — list the map objects of a small area from GameGIS Broker, for naming them after a quest legend
// (owner decision 2026-11-19). Runs in GitHub Actions (workflow broker-extract): the Broker tile site is not
// reachable from the developer's sandbox. Reads .github/broker-extract-request.json, writes reports/broker/<slug>.*
//
// Written to Git: object types, OSM tags and real names of PUBLIC map objects, sizes, and positions RELATIVE to the
// area centre (metres, compass direction). No absolute coordinates, nothing about people.
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {createTileClient} from './vendor/gamegis-client.js';

const MIRRORS = ['https://yashynvalerii-dev.github.io/gamegis-tiles/', 'https://gamegis-tiles.pages.dev/'];
const R = 6371008.8, rad = Math.PI / 180;

export function toXY(center, [lon, lat]) { // metres east / north of the centre (equirectangular is fine at 1 km)
  return [(lon - center.lon) * rad * R * Math.cos(center.lat * rad), (lat - center.lat) * rad * R];
}
const dist = ([x, y]) => Math.hypot(x, y);
const DIRS = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
const dirOf = ([x, y]) => DIRS[Math.round(((Math.atan2(x, y) / rad + 360) % 360) / 22.5) % 16];

function rings(geom) {
  if (!geom) return [];
  if (geom.type === 'Point') return [[geom.coordinates]];
  if (geom.type === 'LineString') return [geom.coordinates];
  if (geom.type === 'Polygon' || geom.type === 'MultiLineString') return geom.coordinates;
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
  return [];
}

function measure(center, f) {
  const g = f.geometry;
  const pts = rings(g).flat().map(p => toXY(center, p));
  if (!pts.length) return null;
  let length = 0, area = 0;
  if (g.type === 'LineString' || g.type === 'MultiLineString') {
    for (const line of rings(g)) for (let i = 1; i < line.length; i += 1) length += dist(sub(toXY(center, line[i]), toXY(center, line[i - 1])));
  }
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) poly.forEach((ring, k) => { const a = Math.abs(shoelace(ring.map(p => toXY(center, p)))); area += k === 0 ? a : -a; });
  }
  const anchor = f.properties?.anchor ? toXY(center, f.properties.anchor) : mean(pts);
  const nearest = Math.min(...pts.map(dist));
  return {anchor, nearest, length: Math.round(length), area: Math.round(area)};
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mean = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
function shoelace(p) { let s = 0; for (let i = 0; i < p.length; i += 1) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return s / 2; }

const KEYS = ['highway', 'building', 'amenity', 'shop', 'tourism', 'historic', 'leisure', 'landuse', 'natural', 'man_made', 'railway', 'public_transport', 'waterway', 'office', 'craft', 'healthcare', 'sport', 'power', 'barrier'];
function kindOf(tags = {}) {
  for (const k of KEYS) if (tags[k] !== undefined) return `${k}=${tags[k]}`;
  return Object.keys(tags)[0] ? `${Object.keys(tags)[0]}=${tags[Object.keys(tags)[0]]}` : 'unknown';
}

export function centerFrom(data, streets, fallback) {
  const want = new Set(streets.map(s => s.toLowerCase()));
  const pts = [];
  for (const g of ['walkableWays', 'sidewalkStreets', 'majorRoads']) {
    for (const f of data[g] || []) if (want.has(String(f.properties?.tags?.name || '').toLowerCase())) pts.push(...rings(f.geometry).flat());
  }
  if (!pts.length) return {...fallback, from: 'request'};
  return {lat: pts.reduce((s, p) => s + p[1], 0) / pts.length, lon: pts.reduce((s, p) => s + p[0], 0) / pts.length, from: `streets(${pts.length} pts)`};
}

export function listObjects(data, center, radiusM) {
  const out = [];
  for (const [group, feats] of Object.entries(data)) {
    for (const f of feats) {
      const m = measure(center, f);
      if (!m || m.nearest > radiusM) continue;
      const tags = f.properties?.tags || {};
      out.push({
        group, kind: f.properties?.poiKind || kindOf(tags), name: tags.name || f.properties?.name || '',
        ref: `${f.properties?.sourceType}/${f.properties?.sourceId}`,
        distM: Math.round(dist(m.anchor) / 10) * 10, dir: dirOf(m.anchor),
        x: Math.round(m.anchor[0]), y: Math.round(m.anchor[1]),
        lengthM: m.length || undefined, areaM2: m.area || undefined,
        tags: Object.fromEntries(Object.entries(tags).filter(([k]) => k !== 'name').slice(0, 8)),
      });
    }
  }
  return out.sort((a, b) => a.group.localeCompare(b.group) || a.distM - b.distM);
}

export function svgSketch(objects, radiusM) {
  const S = 800 / (2 * radiusM * 1.1), cx = 400, cy = 400;
  const P = ([x, y]) => `${(cx + x * S).toFixed(1)},${(cy - y * S).toFixed(1)}`;
  const color = {buildings: '#b8a48a', walkableWays: '#d0402b', sidewalkStreets: '#d08a2b', majorRoads: '#555', pois: '#2b6fd0', water: '#4aa3df', landUse: '#9fc58f', occupants: '#8a2bd0', transport: '#2bb0a0', railways: '#222', restrictedAreas: '#e00'};
  const parts = objects.map((o, i) => `<circle cx="${(cx + o.x * S).toFixed(1)}" cy="${(cy - o.y * S).toFixed(1)}" r="${o.group === 'pois' ? 6 : 3}" fill="${color[o.group] || '#999'}"><title>#${i + 1} ${o.group} ${o.kind} ${o.name}</title></circle>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800"><rect width="800" height="800" fill="#f4f1ea"/><circle cx="400" cy="400" r="${(radiusM * S).toFixed(1)}" fill="none" stroke="#999" stroke-dasharray="6 6"/>${parts.join('')}<text x="10" y="790" font-size="12" fill="#555">Схема без подложки: центр района, круг ${radiusM} м. © OpenStreetMap contributors (ODbL)</text></svg>\n`;
}

export function assertSafe(text) {
  if (/\b\d{1,3}\.\d{5,}\b/.test(text)) throw Error('absolute coordinates must not be written');
}

async function run() {
  const req = JSON.parse(readFileSync('.github/broker-extract-request.json', 'utf8'));
  const client = createTileClient({mirrors: MIRRORS, cacheName: null});
  const wide = await client.getArea({lat: req.lat, lon: req.lon, radiusM: req.searchRadiusM});
  const center = centerFrom(wide.data, req.anchorStreets || [], {lat: req.lat, lon: req.lon});
  const objects = listObjects(wide.data, center, req.radiusM);
  const counts = {};
  for (const o of objects) counts[o.group] = (counts[o.group] || 0) + 1;
  const result = {slug: req.slug, title: req.title, radiusM: req.radiusM, centerFrom: center.from, status: wide.status,
    readyTiles: wide.readyTiles, totalTiles: wide.totalTiles, dataTimestamp: wide.dataTimestamp, attribution: wide.attribution,
    counts, objects};
  const json = `${JSON.stringify(result, null, 1)}\n`;
  const svg = svgSketch(objects, req.radiusM);
  assertSafe(json); assertSafe(svg);
  mkdirSync('reports/broker', {recursive: true});
  writeFileSync(`reports/broker/${req.slug}.json`, json);
  writeFileSync(`reports/broker/${req.slug}.svg`, svg);
  console.log(`OK ${req.slug}: ${objects.length} objects, ${wide.status} ${wide.readyTiles}/${wide.totalTiles}, centre from ${center.from}`);
}

if (import.meta.url === `file://${process.argv[1]}`) run().catch(e => { console.error(e.stack || e.message); process.exit(1); });

// D-066 (owner 2026-12-13, experiment): objects of the whole planet from OpenFreeMap vector tiles (OpenMapTiles schema,
// built from OpenStreetMap; free, no key, «as is»). Read with Mapbox's vector-tile + pbf (BSD) and turned into the same
// map objects as Broker's (public/map/osm.js), so the studio's tools work on them: click, «+ по контуру», «+ в точку».
// Coarser than Broker: classes and names, no fences / entrances / access. A feature id IS the OSM id as Planetiler /
// OpenMapTiles encode it (osm id × 10 + 1 node / 2 way / 3 relation) — the probe of 14.12 matched 98–100 % with Broker
// (D-071), so a zone made from a tile object keeps its OSM key, the same as Broker's. Nothing is stored: tiles on demand.
import {VectorTile} from '../vendor/vector-tile/vector-tile.js';
import {PbfReader} from '../vendor/vector-tile/pbf.js';
import {kindOf, ringAreaM2} from './osm.js';

export const OFM_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const OFM_ZOOM = 14; // the most detailed level of the OpenMapTiles schema
export const OFM_MIN_VIEW_ZOOM = 16; // below this the view covers too many tiles
export const OFM_CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const LAYERS = ['landcover', 'landuse', 'park', 'water', 'waterway', 'building', 'transportation', 'poi', 'aeroway'];

/** Tiles {x, y} of zoom z that cover a box {south, west, north, east} (Web Mercator). */
export function tilesFor(b, z = OFM_ZOOM) {
  const n = 2 ** z;
  const tx = lon => Math.floor((lon + 180) / 360 * n);
  const ty = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
  const out = [];
  for (let x = tx(b.west); x <= tx(b.east); x++) for (let y = ty(b.north); y <= ty(b.south); y++) out.push({x, y, z});
  return out;
}

/** OpenMapTiles classes → OSM-like tags, so the drawing and the card speak the same language as Broker's objects. */
export function tagsOf(layer, p = {}) {
  const name = p['name:ru'] || p.name || p['name:latin'] || undefined;
  const t = {};
  const cls = p.class, sub = p.subclass;
  if (layer === 'building') t.building = 'yes';
  else if (layer === 'transportation') {
    if (['rail', 'transit'].includes(cls)) t.railway = sub || 'rail';
    else if (cls === 'path') t.highway = sub || 'path';
    else if (cls === 'minor') t.highway = 'residential';
    else if (cls === 'track') t.highway = 'track';
    else if (cls === 'service') t.highway = 'service';
    else if (cls) t.highway = cls.replace(/_construction$/, '');
    if (p.brunnel) t[p.brunnel] = 'yes';
  } else if (layer === 'water') t.natural = 'water';
  else if (layer === 'waterway') t.waterway = cls || 'stream';
  else if (layer === 'landcover') {
    if (cls === 'wood') t.natural = 'wood';
    else if (cls === 'wetland') t.natural = 'wetland';
    else if (['sand', 'rock', 'ice'].includes(cls)) t.natural = cls === 'ice' ? 'glacier' : cls === 'rock' ? 'bare_rock' : 'sand';
    else t.landuse = sub || cls || 'grass';
  } else if (layer === 'landuse') {
    if (['school', 'kindergarten', 'university', 'college', 'hospital'].includes(cls)) t.amenity = cls;
    else if (['pitch', 'playground', 'track', 'stadium', 'garden', 'zoo'].includes(cls)) t.leisure = cls;
    else t.landuse = cls || 'yes';
  } else if (layer === 'park') t.leisure = cls === 'nature_reserve' || cls === 'protected_area' ? 'nature_reserve' : 'park';
  else if (layer === 'aeroway') t.aeroway = cls || 'yes';
  else if (layer === 'poi') t[poiKey(cls, sub)] = sub || cls || 'yes';
  if (name) t.name = name;
  return t;
}
const SHOP_CLASSES = new Set(['shop', 'grocery', 'clothing_store', 'bakery', 'alcohol_shop', 'butcher', 'furniture', 'hardware', 'jewelry',
  'florist', 'books', 'car', 'electronics', 'beauty', 'mobile_phone', 'shoe', 'toys', 'gift', 'music', 'laundry', 'optician']);
function poiKey(cls, sub) {
  if (SHOP_CLASSES.has(cls)) return 'shop';
  if (['attraction', 'museum', 'information', 'lodging', 'campsite', 'picnic_site', 'viewpoint'].includes(cls)) return 'tourism';
  if (['monument', 'castle', 'ruins', 'memorial', 'archaeological_site', 'wayside_cross'].includes(cls) || sub === 'monument') return 'historic';
  if (['park', 'garden', 'playground', 'pitch', 'stadium', 'sports_centre', 'swimming_pool', 'golf', 'dog_park'].includes(cls)) return 'leisure';
  if (['bus', 'railway', 'tram', 'subway', 'ferry_terminal'].includes(cls)) return 'public_transport';
  return 'amenity';
}

/**
 * Features of one tile, decoded to GeoJSON ({layer, id, properties, geometry}), → our objects. Pure: tested without the
 * network. key — «ofm/<layer>/<id or a hash of the shape>»; type 'ofm' (not an OSM element: no link, no OSM id).
 */
/** A tile feature id → its OSM key («way/123»), or null (no id, or the type digit 0: the type is not said). */
export function osmKeyOf(id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n < 10) return null;
  const type = {1: 'node', 2: 'way', 3: 'relation'}[n % 10];
  return type ? `${type}/${Math.floor(n / 10)}` : null;
}

export function objectsFromFeatures(features) {
  const out = [];
  for (const f of features || []) {
    if (!LAYERS.includes(f.layer) || !f.geometry) continue;
    const tags = tagsOf(f.layer, f.properties);
    const g = f.geometry;
    const osm = osmKeyOf(f.id); // D-071: the same key as Broker's object
    const base = {type: 'ofm', id: f.id ?? null, osm, tags, memberOf: [], source: 'ofm', layer: f.layer};
    const add = (shape, latlngs, extra = {}) => out.push({...base, key: `ofm/${f.layer}/${f.id ?? hashOf(latlngs)}${out.some(o => o.key === `ofm/${f.layer}/${f.id}`) ? `-${out.length}` : ''}`,
      shape, kind: kindOf(tags, shape), latlngs, ...extra});
    if (g.type === 'Point') add('point', [g.coordinates[1], g.coordinates[0]]);
    else if (g.type === 'LineString') add('line', g.coordinates.map(([lon, lat]) => [lat, lon]), {lengthM: lengthOf(g.coordinates)});
    else if (g.type === 'MultiLineString') for (const l of g.coordinates) add('line', l.map(([lon, lat]) => [lat, lon]), {lengthM: lengthOf(l)});
    else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
        const rings = poly.map(r => r.map(([lon, lat]) => [lat, lon]));
        if (!rings[0] || rings[0].length < 4) continue;
        add('area', rings.length === 1 ? rings[0] : rings, {sizeM2: ringAreaM2(rings[0])});
      }
    }
  }
  return out;
}

/** One tile's bytes → GeoJSON-like features of the layers we use. */
export function decodeTile(bytes, {x, y, z}) {
  const tile = new VectorTile(new PbfReader(new Uint8Array(bytes)));
  const out = [];
  for (const name of LAYERS) {
    const l = tile.layers[name];
    if (!l) continue;
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i);
      const gj = f.toGeoJSON(x, y, z);
      out.push({layer: name, id: f.id ?? null, properties: f.properties, geometry: gj.geometry});
    }
  }
  return out;
}

/**
 * A loader for the studio: fetch() of the tile URL template from the TileJSON (once), tiles cached in memory,
 * a failed source not asked again for a minute (a circuit breaker). load(bounds) → objects of those tiles.
 */
export function createOfmLoader({fetchFn = globalThis.fetch?.bind(globalThis), tilejson = OFM_TILEJSON} = {}) {
  let template = null, brokenUntil = 0;
  const cache = new Map(); // "z/x/y" → objects
  // one TileJSON request even when several tiles ask at once (a shared promise); a failure lets the next load retry
  function url() {
    template ??= (async () => {
      const r = await fetchFn(tilejson);
      if (!r.ok) throw new Error(`OpenFreeMap TileJSON ${r.status}`);
      const t = (await r.json()).tiles?.[0];
      if (!t) throw new Error('OpenFreeMap TileJSON without tiles');
      return t;
    })().catch(error => { template = null; throw error; });
    return template;
  }
  async function tile(t) {
    const k = `${t.z}/${t.x}/${t.y}`;
    if (cache.has(k)) return cache.get(k);
    const r = await fetchFn((await url()).replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y));
    if (!r.ok) throw new Error(`OpenFreeMap tile ${k}: ${r.status}`);
    const objects = objectsFromFeatures(decodeTile(await r.arrayBuffer(), t));
    cache.set(k, objects);
    if (cache.size > 24) cache.delete(cache.keys().next().value);
    return objects;
  }
  return {
    async load(bounds, {max = 6} = {}) {
      if (Date.now() < brokenUntil) throw new Error('OpenFreeMap is not answering — a minute pause');
      const list = tilesFor(bounds).slice(0, max); // a studio view at zoom ≥ 16 covers 1–4 tiles; «вокруг меня» ~1 km — up to 9
      try {
        const all = (await Promise.all(list.map(tile))).flat();
        const seen = new Set();
        return all.filter(o => (seen.has(o.key) ? false : seen.add(o.key))); // a feature cut by two tiles is drawn once per piece
      } catch (error) { brokenUntil = Date.now() + 60000; throw error; }
    },
    cached: () => cache.size,
  };
}

function lengthOf(coords) {
  let m = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lo1, la1] = coords[i - 1], [lo2, la2] = coords[i];
    const k = Math.cos((la1 + la2) / 2 * Math.PI / 180);
    m += Math.hypot((lo2 - lo1) * 111320 * k, (la2 - la1) * 110540);
  }
  return Math.round(m);
}
function hashOf(latlngs) {
  const s = JSON.stringify(latlngs).slice(0, 400);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// OSM objects of a GameGIS Broker full-map area (client 1.8 getFullArea, Overpass "out body geom" shape) turned into
// map objects the constructor can draw and click. Pure functions, no Leaflet, no DOM — tested in tests/osm.test.mjs.
//
// Owner decisions 2026-11-19: the organizer sees the truth (real data and names); 100% of the area's objects are
// clickable. So every element of the area ends up either as a drawn object, or — when drawing it would only repeat
// geometry that is already drawn (untagged vertices, untagged ring members, route/boundary relations) — inside the
// card of the drawn objects it belongs to. buildObjects() reports that split in `stats` so tests can prove 100%.

// Keys whose closed ways are areas (polygons) unless area=no. Lines by nature (highway, barrier…) need area=yes.
const AREA_KEYS = ['building', 'building:part', 'landuse', 'leisure', 'amenity', 'shop', 'tourism', 'historic', 'man_made',
  'place', 'water', 'aeroway', 'military', 'craft', 'office', 'healthcare', 'public_transport', 'area:highway', 'sport',
  'emergency', 'club', 'parking', 'power', 'golf', 'indoor'];
const LINE_NATURAL = new Set(['coastline', 'tree_row', 'cliff', 'ridge', 'arete', 'earth_bank', 'valley', 'gorge']);
const LINE_MAN_MADE = new Set(['embankment', 'pipeline', 'cutline', 'breakwater', 'groyne', 'dyke']);

const GREEN_LANDUSE = new Set(['grass', 'forest', 'meadow', 'village_green', 'allotments', 'cemetery', 'orchard',
  'recreation_ground', 'flowerbed', 'plant_nursery', 'vineyard', 'greenfield', 'farmland', 'greenhouse_horticulture']);
const GREEN_LEISURE = new Set(['park', 'garden', 'playground', 'pitch', 'dog_park', 'nature_reserve', 'common',
  'recreation_ground', 'golf_course', 'miniature_golf', 'sports_centre', 'track', 'schoolyard']);
const GREEN_NATURAL = new Set(['wood', 'scrub', 'grassland', 'heath', 'wetland', 'tree_row', 'shrubbery', 'fell']);
const MAJOR_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link',
  'primary_link', 'secondary_link', 'tertiary_link']);
const STREETS = new Set(['residential', 'unclassified', 'living_street', 'service', 'road', 'busway', 'bus_guideway']);
const PATHS = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'track', 'bridleway', 'corridor', 'via_ferrata']);

// Main tag of an object, in this priority: it decides the type line of the card (key=value → locale 'osm.t.k=v').
export const TYPE_KEYS = ['building', 'building:part', 'highway', 'railway', 'waterway', 'natural', 'landuse', 'leisure',
  'amenity', 'shop', 'tourism', 'historic', 'man_made', 'barrier', 'power', 'public_transport', 'emergency', 'entrance',
  'place', 'office', 'craft', 'healthcare', 'sport', 'advertising', 'boundary', 'route', 'type'];

export const keyOf = el => `${el.type}/${el.id}`;
const hasTags = el => Boolean(el.tags && Object.keys(el.tags).length);

export function mainTag(tags = {}) {
  for (const k of TYPE_KEYS) if (tags[k] !== undefined) return [k, tags[k]];
  const first = Object.keys(tags).find(k => !/^(name|addr:|source|note|fixme|description|ref)/.test(k));
  return first ? [first, tags[first]] : null;
}

/** Is a closed way with these tags an area (true) or a closed line (false)? */
export function isArea(tags = {}) {
  if (tags.area === 'no') return false;
  if (tags.area === 'yes') return true;
  if (tags.highway || tags.barrier || tags.railway || ['line', 'minor_line', 'cable'].includes(tags.power)) return false;
  if (tags.waterway) return ['riverbank', 'dock', 'boatyard', 'dam'].includes(tags.waterway);
  if (tags.natural) return !LINE_NATURAL.has(tags.natural);
  if (tags.man_made && LINE_MAN_MADE.has(tags.man_made)) return false;
  return AREA_KEYS.some(k => tags[k] !== undefined);
}

/** Drawing family of an object: decides colour and which objects lie above which. */
export function kindOf(tags = {}, shape) {
  const k = baseKind(tags, shape);
  if (shape !== 'line') return k;
  // Open ways of area-like things (a tree row, an unclosed outline) are still lines on the map.
  return k === 'green' ? 'greenline' : k === 'water' ? 'waterway' : ['building', 'landuse', 'paved'].includes(k) ? 'line' : k;
}

function baseKind(tags, shape) {
  if (shape === 'point') {
    if (tags.natural === 'tree') return 'tree';
    if (tags.entrance || tags.door) return 'entrance';
    // Street furniture and network nodes (lamps, crossings, poles, manholes…): small grey dots, still clickable.
    const notable = ['amenity', 'shop', 'tourism', 'historic', 'leisure', 'emergency', 'office', 'craft', 'healthcare',
      'public_transport', 'name'].some(k => tags[k] !== undefined);
    if (!notable && ['highway', 'barrier', 'power', 'man_made', 'railway', 'traffic_sign', 'crossing', 'kerb', 'advertising']
      .some(k => tags[k] !== undefined)) return 'minor';
    return 'poi';
  }
  if (tags.building || tags['building:part']) return 'building';
  if (tags.natural === 'water' || tags.water || ['riverbank', 'dock'].includes(tags.waterway) ||
      ['reservoir', 'basin'].includes(tags.landuse) || (shape === 'area' && tags.amenity === 'fountain')) return 'water';
  if (shape === 'area' && (tags.highway || tags.railway)) return 'paved'; // squares, platforms drawn as surfaces
  if (shape === 'area' && tags.barrier) return 'landuse';
  if (tags.waterway) return 'waterway';
  if (tags.railway) return 'rail';
  if (tags.highway) {
    if (MAJOR_ROADS.has(tags.highway)) return 'road';
    if (STREETS.has(tags.highway)) return 'street';
    if (PATHS.has(tags.highway)) return 'path';
    return 'street';
  }
  if (tags.barrier) return 'barrier';
  if (GREEN_LANDUSE.has(tags.landuse) || GREEN_LEISURE.has(tags.leisure) || GREEN_NATURAL.has(tags.natural)) return 'green';
  if (tags.amenity === 'parking' || tags['area:highway'] || tags.place === 'square') return 'paved';
  if (tags.power) return shape === 'area' ? 'landuse' : 'power';
  return shape === 'area' ? 'landuse' : 'line';
}

// Drawing tiers: lower first. Areas share one tier sorted by size (smaller on top, so every area stays clickable),
// then lines, then points — a click always reaches the smallest thing under the cursor.
const LINE_TIER = {waterway: 1, greenline: 1, rail: 2, road: 3, street: 3, power: 4, path: 5, line: 5, barrier: 6};

const ptKey = p => `${p.lat},${p.lon}`;
const toLatLngs = geometry => (geometry || []).filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).map(p => [p.lat, p.lon]);

/** Joins way pieces (arrays of {lat, lon}) end to end into closed rings. Unclosable leftovers are closed as they are. */
export function joinRings(pieces) {
  const open = pieces.map(p => p.filter(q => q && Number.isFinite(q.lat))).filter(p => p.length > 1);
  const rings = [];
  while (open.length) {
    let ring = open.shift().slice();
    let grew = true;
    while (ptKey(ring[0]) !== ptKey(ring.at(-1)) && grew) {
      grew = false;
      const end = ptKey(ring.at(-1));
      for (let i = 0; i < open.length; i++) {
        const p = open[i];
        if (ptKey(p[0]) === end) ring = ring.concat(p.slice(1));
        else if (ptKey(p.at(-1)) === end) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        open.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 3) rings.push(ring.map(q => [q.lat, q.lon]));
  }
  return rings;
}

/** Approximate size of a ring in square metres (equirectangular, fine for sorting). */
export function ringAreaM2(ring) {
  if (!ring || ring.length < 3) return 0;
  const lat0 = ring[0][0] * Math.PI / 180;
  const kx = 111320 * Math.cos(lat0), ky = 110540;
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += (ring[j][1] * kx) * (ring[i][0] * ky) - (ring[i][1] * kx) * (ring[j][0] * ky);
  }
  return Math.abs(s / 2);
}

function lineLengthM(latlngs) {
  let m = 0;
  for (let i = 1; i < latlngs.length; i++) {
    const [a, b] = [latlngs[i - 1], latlngs[i]];
    const kx = 111320 * Math.cos(a[0] * Math.PI / 180);
    m += Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540);
  }
  return m;
}

/**
 * area → {objects, byKey, stats}. objects are in drawing order (draw first → last; the last one wins a click).
 * object: {key, type, id, tags, shape: 'point'|'line'|'area', kind, latlngs, sizeM2?, lengthM?, memberOf: [keys], members?}
 */
export function buildObjects(area) {
  const elements = Array.isArray(area?.elements) ? area.elements : [];
  const memberOf = new Map(); // element key → relation keys
  for (const el of elements) {
    if (el.type !== 'relation') continue;
    for (const m of el.members || []) {
      const k = `${m.type}/${m.ref}`;
      if (!memberOf.has(k)) memberOf.set(k, []);
      memberOf.get(k).push(keyOf(el));
    }
  }
  const areaRelations = new Set(elements.filter(el => el.type === 'relation' && el.tags?.type === 'multipolygon').map(keyOf));

  const objects = [];
  const covered = []; // keys not drawn on their own but reachable through a drawn object's card
  const skipped = []; // keys with nothing to draw (no usable geometry)
  for (const el of elements) {
    const key = keyOf(el);
    const tags = el.tags || {};
    const parents = memberOf.get(key) || [];
    const base = {key, type: el.type, id: el.id, tags, memberOf: parents};
    if (el.type === 'node') {
      if (!Number.isFinite(el.lat) || !Number.isFinite(el.lon)) { skipped.push(key); continue; }
      if (!hasTags(el)) { (parents.length ? covered : skipped).push(key); continue; }
      objects.push({...base, shape: 'point', kind: kindOf(tags, 'point'), latlngs: [el.lat, el.lon]});
    } else if (el.type === 'way') {
      const latlngs = toLatLngs(el.geometry);
      if (latlngs.length < 2) { skipped.push(key); continue; }
      // An untagged way that only outlines a multipolygon is drawn as part of that multipolygon.
      if (!hasTags(el) && parents.some(p => areaRelations.has(p))) { covered.push(key); continue; }
      const closed = latlngs.length > 3 && ptKey({lat: latlngs[0][0], lon: latlngs[0][1]}) === ptKey({lat: latlngs.at(-1)[0], lon: latlngs.at(-1)[1]});
      const shape = closed && isArea(tags) ? 'area' : 'line';
      const o = {...base, shape, kind: kindOf(tags, shape), latlngs};
      if (shape === 'area') o.sizeM2 = ringAreaM2(latlngs); else o.lengthM = lineLengthM(latlngs);
      objects.push(o);
    } else if (el.type === 'relation') {
      const members = (el.members || []).map(m => ({key: `${m.type}/${m.ref}`, role: m.role || ''}));
      if (areaRelations.has(key)) {
        const outer = (el.members || []).filter(m => m.type === 'way' && m.role !== 'inner').map(m => m.geometry || []);
        const inner = (el.members || []).filter(m => m.type === 'way' && m.role === 'inner').map(m => m.geometry || []);
        const outers = joinRings(outer);
        if (!outers.length) { skipped.push(key); continue; }
        const rings = [...outers, ...joinRings(inner)];
        objects.push({...base, shape: 'area', kind: kindOf(tags, 'area'), latlngs: rings, members,
          sizeM2: outers.reduce((s, r) => s + ringAreaM2(r), 0)});
      } else {
        // Routes, boundaries, sites, restrictions…: their members are drawn; the relation shows in their cards.
        covered.push(key);
      }
    } else skipped.push(key);
  }

  const tier = o => (o.shape === 'area' ? 0 : o.shape === 'line' ? LINE_TIER[o.kind] ?? 5 : 10);
  objects.sort((a, b) => tier(a) - tier(b) || (a.shape === 'area' ? b.sizeM2 - a.sizeM2 : 0));

  const byKey = new Map(objects.map(o => [o.key, o]));
  const relations = new Map(elements.filter(el => el.type === 'relation').map(el => [keyOf(el), {key: keyOf(el), id: el.id, tags: el.tags || {}}]));
  const kinds = {};
  for (const o of objects) kinds[o.kind] = (kinds[o.kind] || 0) + 1;
  return {
    objects, byKey, relations,
    stats: {elements: elements.length, drawn: objects.length, covered: covered.length, skipped: skipped.length,
      named: objects.filter(o => o.tags.name).length, kinds, skippedKeys: skipped.slice(0, 20)},
  };
}

/** Size shown in the object card: area in m², line length in m, nothing for points. */
export function sizeText(o) {
  if (o.shape === 'area') return {unit: 'm2', value: Math.round(o.sizeM2)};
  if (o.shape === 'line') return {unit: 'm', value: Math.round(o.lengthM)};
  return null;
}

/** Bounds [[south, west], [north, east]] of all drawn objects, or null. */
export function boundsOf(objects) {
  let s = 90, w = 180, n = -90, e = -180, any = false;
  const visit = p => { any = true; s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); };
  for (const o of objects) {
    if (o.shape === 'point') visit(o.latlngs);
    else if (o.type === 'relation') o.latlngs.forEach(r => r.forEach(visit));
    else o.latlngs.forEach(visit);
  }
  return any ? [[s, w], [n, e]] : null;
}

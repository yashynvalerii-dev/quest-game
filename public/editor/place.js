// A task place taken from an object of the Broker map (public/map/osm.js objects): counted by the object's contour
// (Э2, engine/arrival.js) — building, park, square by their area; street, path, river by their line. Points (a bench,
// a monument) have no form: they stay circles. Pure; tests: tests/place.test.mjs.
import {isShape, simplify, pointCount} from '../engine/shape.js';
import {LIMITS, ZONE_DEFAULTS} from '../quest/format.js';

const round = v => Math.round(v * 1e6) / 1e6;
const pt = p => [round(p[0]), round(p[1])];

/** The object's form → shape ({type: 'area', rings} | {type: 'line', path}) or null. */
export function objectShape(o) {
  if (!o || !Array.isArray(o.latlngs)) return null;
  let shape = null;
  if (o.shape === 'area') {
    // a way: one ring [[lat, lon]…]; a multipolygon relation: rings [[[lat, lon]…]…]
    const rings = Array.isArray(o.latlngs[0]?.[0]) ? o.latlngs : [o.latlngs];
    shape = {type: 'area', rings: rings.map(r => r.map(pt))};
  } else if (o.shape === 'line') shape = {type: 'line', path: o.latlngs.map(pt)};
  if (!shape || !isShape(shape)) return null;
  shape = simplify(shape);
  const count = pointCount(shape);
  if (count > LIMITS.shapePoints) shape = simplify(shape, Math.max(4, Math.floor(LIMITS.shapePoints / (shape.rings?.length || 1))));
  return isShape(shape) && pointCount(shape) <= LIMITS.shapePoints ? shape : null;
}

/** A place patch for a task «по контуру» of the object; the marker stays where the organizer clicked. null — no form. */
export function contourPlace(o, latlng) {
  const shape = objectShape(o);
  if (!shape) return null;
  // an OpenFreeMap object (D-066) carries its OSM key in o.osm (D-071: the tile id decoded) — the same key as Broker's
  return {kind: 'object', lat: round(latlng.lat), lon: round(latlng.lng ?? latlng.lon), osm: o.osm || (/^(node|way|relation)\/\d+$/.test(String(o.key)) ? o.key : undefined), shape}; // o.osm: a tile object (D-071)
}

/** Back to a circle at the same point (the object's form is dropped). */
export const circlePlace = place => ({kind: 'circle', lat: place.lat, lon: place.lon, osm: undefined, shape: undefined});

/** A shape drawn on the map (Leaflet-Geoman, K3.2): points [[lat, lon]…] of a polygon or rectangle → a place
 * counted by that outline; the marker at its middle. null — fewer than 3 points. */
export function drawnArea(points) {
  const ring = (points || []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(pt);
  if (ring.length < 3) return null;
  const first = ring[0], last = ring.at(-1);
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([...first]);
  const open = ring.slice(0, -1);
  const shape = simplify({type: 'area', rings: [ring]});
  if (!isShape(shape)) return null;
  return {kind: 'object', lat: round(open.reduce((s, p) => s + p[0], 0) / open.length), lon: round(open.reduce((s, p) => s + p[1], 0) / open.length),
    osm: undefined, shape};
}

/** A circle drawn on the map → a circle place (radius in whole metres, 1…1000). */
export function drawnCircle(lat, lon, radius) {
  return {kind: 'circle', lat: round(lat), lon: round(lon), radiusM: Math.min(LIMITS.radiusMax, Math.max(LIMITS.radiusMin, Math.round(radius))),
    osm: undefined, shape: undefined};
}

/** The selected zone / character / task moved to a point (owner 14.12): a circle there, keeping its radius and GPS
 *  margin when it was a circle already; from a contour — the defaults. Shape, OSM key and the like are dropped. */
export function placeAtPoint(place, point) {
  const was = place && place.kind !== 'object' ? place : {};
  const keep = Object.fromEntries(['radiusM', 'playerRadiusM', 'exitBufferPct'].filter(k => Number.isFinite(was[k])).map(k => [k, was[k]]));
  return {...ZONE_DEFAULTS, ...keep, kind: 'circle', lat: point.lat, lon: point.lon};
}

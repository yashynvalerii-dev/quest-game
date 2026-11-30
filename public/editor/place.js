// A task place taken from an object of the Broker map (public/map/osm.js objects): counted by the object's contour
// (Э2, engine/arrival.js) — building, park, square by their area; street, path, river by their line. Points (a bench,
// a monument) have no form: they stay circles. Pure; tests: tests/place.test.mjs.
import {isShape, simplify, pointCount} from '../engine/shape.js';
import {LIMITS} from '../quest/format.js';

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
  return {kind: 'object', lat: round(latlng.lat), lon: round(latlng.lng ?? latlng.lon), osm: o.key, shape};
}

/** Back to a circle at the same point (the object's form is dropped). */
export const circlePlace = place => ({kind: 'circle', lat: place.lat, lon: place.lon, osm: undefined, shape: undefined});

// Arrival at a place — the Radar Fox scheme (docs/GOAL_1.md, Radar Fox public/app.js freshGps/detectionState):
//  - a fix counts only when it is fresh (≤ 10 s old), and accurate (≤ min(limit, zone radius));
//  - the zone is the place radius + the player's GPS allowance;
//  - GPS must stay good for 2 s in a row before "you are here";
//  - leaving needs exitBufferPct more distance (no flicker at the edge).
// A place is a circle (centre + radius) or an object's contour (owner 2026-11-28, Э2): for an object the zone is the
// object itself + the GPS margin around it (shape.js — the same module draws the zone in Node-RED).
// Pure: the caller keeps {goodSince, inside} per task and passes it back.
import {distanceM} from './v2.js';
import {shapeDistanceM, isShape} from './shape.js';

export const ARRIVAL = Object.freeze({freshMs: 10000, steadyMs: 2000, accuracyLimitM: 20});

export const byContour = place => place?.kind === 'object' && isShape(place.shape);

/** Circle: radius + the player's GPS allowance. Contour: the allowance alone (the object itself counts as 0 m). */
export function zoneRadius(place) {
  if (byContour(place)) return Number(place?.playerRadiusM) || 0;
  return (Number(place?.radiusM) || 0) + (Number(place?.playerRadiusM) || 0);
}

/** Metres that are compared with zoneRadius: to the centre (circle) or to the object (contour; 0 inside an area). */
export function zoneDistance(place, pt) {
  return byContour(place) ? shapeDistanceM(place.shape, pt) : distanceM(pt, place);
}

/**
 * fix: {lat, lon, accuracy, at} (at — game time of the sample); now — game time.
 * prev: {goodSince: number|null, inside: boolean}. Returns the new {goodSince, inside, distance, valid}.
 */
export function arrivalStep(place, fix, now, prev = {goodSince: null, inside: false}, {accuracyLimitM = ARRIVAL.accuracyLimitM} = {}) {
  const radius = zoneRadius(place);
  const fresh = Boolean(fix) && Number.isFinite(fix.lat) && Number.isFinite(fix.lon) && Number.isFinite(fix.accuracy)
    && Number.isFinite(fix.at) && now - fix.at <= ARRIVAL.freshMs && now - fix.at >= -1000;
  const contour = byContour(place);
  // A contour zone can be thin (margin 5 m around a building): the accuracy limit then is at least 10 m.
  const valid = fresh && fix.accuracy <= Math.min(accuracyLimitM, contour ? Math.max(radius, 10) : radius);
  const goodSince = valid ? (prev.goodSince ?? now) : null;
  const steady = valid && now - goodSince >= ARRIVAL.steadyMs;
  const distance = fresh && (contour || Number.isFinite(place?.lat)) ? zoneDistance(place, fix) : null;
  const extra = prev.inside ? (Number(place?.exitBufferPct) || 0) / 100 : 0;
  // Leaving a contour zone needs the exit buffer of the margin, at least 2 m (a zero margin must not flicker either).
  const limit = contour ? radius + (prev.inside ? Math.max(2, radius * extra) : 0) : radius * (1 + extra);
  let inside;
  if (!valid) inside = false;
  else if (prev.inside) inside = distance <= limit + 1e-7;          // stay inside while GPS stays good
  else inside = steady && distance <= limit + 1e-7;                   // enter only after 2 s of good GPS
  return {goodSince, inside, distance, valid};
}

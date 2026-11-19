// Arrival at a place — the Radar Fox scheme (docs/GOAL_1.md, Radar Fox public/app.js freshGps/detectionState):
//  - a fix counts only when it is fresh (≤ 10 s old), and accurate (≤ min(limit, zone radius));
//  - the zone is the place radius + the player's GPS allowance;
//  - GPS must stay good for 2 s in a row before "you are here";
//  - leaving needs exitBufferPct more distance (no flicker at the edge).
// Pure: the caller keeps {goodSince, inside} per task and passes it back.
import {distanceM} from './v2.js';

export const ARRIVAL = Object.freeze({freshMs: 10000, steadyMs: 2000, accuracyLimitM: 20});

export function zoneRadius(place) {
  return (Number(place?.radiusM) || 0) + (Number(place?.playerRadiusM) || 0);
}

/**
 * fix: {lat, lon, accuracy, at} (at — game time of the sample); now — game time.
 * prev: {goodSince: number|null, inside: boolean}. Returns the new {goodSince, inside, distance, valid}.
 */
export function arrivalStep(place, fix, now, prev = {goodSince: null, inside: false}, {accuracyLimitM = ARRIVAL.accuracyLimitM} = {}) {
  const radius = zoneRadius(place);
  const fresh = Boolean(fix) && Number.isFinite(fix.lat) && Number.isFinite(fix.lon) && Number.isFinite(fix.accuracy)
    && Number.isFinite(fix.at) && now - fix.at <= ARRIVAL.freshMs && now - fix.at >= -1000;
  const valid = fresh && fix.accuracy <= Math.min(accuracyLimitM, radius);
  const goodSince = valid ? (prev.goodSince ?? now) : null;
  const steady = valid && now - goodSince >= ARRIVAL.steadyMs;
  const distance = fresh && Number.isFinite(place?.lat) ? distanceM(fix, place) : null;
  const limit = radius * (prev.inside ? 1 + (Number(place?.exitBufferPct) || 0) / 100 : 1);
  let inside;
  if (!valid) inside = false;
  else if (prev.inside) inside = distance <= limit + 1e-7;          // stay inside while GPS stays good
  else inside = steady && distance <= limit + 1e-7;                   // enter only after 2 s of good GPS
  return {goodSince, inside, distance, valid};
}

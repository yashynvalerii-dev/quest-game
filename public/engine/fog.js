// Туман войны (Free Play stage 3, owner «да на все» 2026-12-05 21:16; reuse agreed by STALKER GPS 2026-12-05 22:51).
// Source: STALKER GPS `src/services/mapKnowledge.js` + `geo.js` (yashynvalerii-dev/stalker-gps-game, build b0162,
// commit cd18afa) — ranks UNKNOWN / INFERRED / SEEN / EXPLORED on a 10 m grid around the visits, the same radii.
// Adapted: the local plane starts at the player's first fix (no «Убежище» here); no line of sight through buildings
// (the engine has no building shapes; STALKER's mapKnowledgeOcclusionEnabled=false behaves the same); a long jump
// between two fixes is filled in (their advice «интерполируйте отрезок»); poor fixes are skipped before the fog.
// Pure: the state lives in st.fog = {on, origin, cells: {"ix,iy": rank}, last}. Tests: tests/fog.test.mjs.

export const KNOWLEDGE = Object.freeze({UNKNOWN: 0, INFERRED: 1, SEEN: 2, EXPLORED: 3});
export const FOG = Object.freeze({
  cellM: 10,        // mapKnowledgeCellSizeM
  visitSpacingM: 8, // mapVisitSpacingM
  exploredM: 12,    // mapExploredRadiusM
  seenM: 50,        // mapSeenRadiusM
  inferredM: 85,    // mapInferredRadiusM
  maxAccuracyM: 30, // a fix worse than this does not open the fog («лучи и пятна»)
  maxJumpM: 300,    // a longer jump is a GPS spike, not a walk: no line is filled in
  maxCells: 60000,  // a state-size guard (~ several km² of walking)
});

const R_LOCAL = 6378137;
export function local(origin, p) {
  return {x: (p.lon - origin.lon) * Math.PI / 180 * R_LOCAL * Math.cos(origin.lat * Math.PI / 180), y: (p.lat - origin.lat) * Math.PI / 180 * R_LOCAL};
}
export function offset(origin, east, north) {
  return {lat: origin.lat + north / R_LOCAL * 180 / Math.PI, lon: origin.lon + east / (R_LOCAL * Math.cos(origin.lat * Math.PI / 180)) * 180 / Math.PI};
}
const key = (ix, iy) => `${ix},${iy}`;

export function newFog(on = false) { return {on: Boolean(on), origin: null, cells: {}, last: null}; }

/** One visit at a local point: cells within the radii go up to their rank (never down). */
function applyVisit(fog, q, radii = FOG) {
  const cell = FOG.cellM, r = radii.inferredM;
  let upgraded = 0;
  for (let ix = Math.floor((q.x - r) / cell); ix <= Math.floor((q.x + r) / cell); ix++) {
    for (let iy = Math.floor((q.y - r) / cell); iy <= Math.floor((q.y + r) / cell); iy++) {
      const d = Math.hypot((ix + 0.5) * cell - q.x, (iy + 0.5) * cell - q.y);
      if (d > r) continue;
      const rank = d <= radii.exploredM ? KNOWLEDGE.EXPLORED : d <= radii.seenM ? KNOWLEDGE.SEEN : KNOWLEDGE.INFERRED;
      const k = key(ix, iy);
      if (rank > (fog.cells[k] || 0)) {
        if (!(k in fog.cells) && Object.keys(fog.cells).length >= FOG.maxCells) continue;
        fog.cells[k] = rank; upgraded++;
      }
    }
  }
  return upgraded;
}

/** A GPS fix while the fog is on: a visit every 8 m, the gap of a fast walk filled in. Returns upgraded cells. */
export function fogVisit(fog, p) {
  if (!fog?.on || !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) return 0;
  if (Number.isFinite(p.accuracy) && p.accuracy > FOG.maxAccuracyM) return 0;
  fog.origin ??= {lat: p.lat, lon: p.lon};
  const q = local(fog.origin, p);
  if (!fog.last) { fog.last = q; return applyVisit(fog, q); }
  const d = Math.hypot(q.x - fog.last.x, q.y - fog.last.y);
  if (d < FOG.visitSpacingM) return 0;
  let upgraded = 0;
  if (d <= FOG.maxJumpM) { // fill the walked line, one visit per spacing
    const steps = Math.floor(d / FOG.visitSpacingM);
    for (let i = 1; i < steps; i++) upgraded += applyVisit(fog, {x: fog.last.x + (q.x - fog.last.x) * i / steps, y: fog.last.y + (q.y - fog.last.y) * i / steps});
  }
  upgraded += applyVisit(fog, q);
  fog.last = q;
  return upgraded;
}

/** The scenario opens the fog around a place (a zone, a step): explored within its radius, seen a little around. */
export function fogReveal(fog, place) {
  if (!fog || !Number.isFinite(place?.lat)) return 0;
  fog.origin ??= {lat: place.lat, lon: place.lon};
  const radius = Math.max(FOG.exploredM, Number(place.radiusM) || 0);
  return applyVisit(fog, local(fog.origin, place), {exploredM: radius, seenM: radius + FOG.seenM - FOG.exploredM, inferredM: radius + FOG.inferredM - FOG.exploredM});
}

/** The rank of the fog at a point (UNKNOWN before the first fix). */
export function fogRankAt(fog, p) {
  if (!fog?.origin || !Number.isFinite(p?.lat)) return KNOWLEDGE.UNKNOWN;
  const q = local(fog.origin, p);
  return fog.cells[key(Math.floor(q.x / FOG.cellM), Math.floor(q.y / FOG.cellM))] || KNOWLEDGE.UNKNOWN;
}

/** Cells as the map draws them: [{lat, lon, rank}] — south-west corners, FOG.cellM metres a side. */
export function fogCells(fog) {
  if (!fog?.origin) return [];
  return Object.entries(fog.cells).map(([k, rank]) => {
    const [ix, iy] = k.split(',').map(Number);
    return {...offset(fog.origin, ix * FOG.cellM, iy * FOG.cellM), rank};
  });
}

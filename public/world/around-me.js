import {sectorCover, sectorDistance, centreOf} from '../engine/nav.js';
import Geohash from '../vendor/latlon-geohash/latlon-geohash.js';
// «Собрать вокруг меня» (D-088 slice 1, owner 2026-12-31): a tester world is laid out around the player from the real map.
// Industry pattern: location-based games place their points from OpenStreetMap tags (Pokémon GO, Ingress — walkable,
// public, away from danger); our filters are the Radar Fox placement rules (copy approved): points only ON walkable ways,
// away from big roads, railways and water, never in private or military land. Runs on the phone: the player's position
// never leaves it (D-088). Pure: objects in, places out — tested without the network.
//
// The template says which places it needs (meta generator «kordon-v1»): a village of homes with the trader, the local
// and a cache; a blockpost with a soldier on the way in; an old shelter with a safe and a hot source out of the village;
// a second place of work («АТП») 150–450 m from the village with the Experimenter's points.

export const AROUND = Object.freeze({
  radiusM: 900,          // the whole world in about 1 km (owner 2026-12-31)
  stepM: 15,             // a candidate point every 15 m along a walkable way
  roadGapM: 15,          // from motorways, trunk, primary, secondary roads
  railGapM: 15,
  village: {minM: 120, maxM: 600, radiusM: 95, homesM: 100, minHomes: 4},
  work: {minM: 150, maxM: 450, radiusM: 90, nearM: 80},
  pointGapM: 35,         // points of one place at least this far apart
  outer: {minM: 150, maxM: 400, gapM: 100}, // the old shelter (safe), the hot source and the caches — out of the village
  firstM: [120, 300],    // the first cache (shown on the map) — nearer the village
  beaconM: 330,          // the beacon cache from the trader: inside the detector's 400 m
  // owner 2027-01-02: the trader's board (a practice range) — spots every recipe takes from at random (spawn points;
  // the places from the Broker's map come with D-052)
  practice: {n: 8, min: 3, minM: 120, maxM: 450, gapM: 80},
  // owner 2027-01-02: a projection is a legend of short legs from landmark to landmark (orienteering, the army's march on
  // bearings): 60–130 m each, at most 3 control points on the way, the last leg ends at the cache
  legs: {minM: 60, maxM: 130, most: 4},
  zoneM: 10,             // a point zone's radius
});

const PATHLIKE = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'track', 'bridleway']);
const WALK = new Set(['footway', 'path', 'pedestrian', 'living_street', 'residential', 'service', 'track', 'cycleway', 'steps', 'unclassified', 'tertiary', 'bridleway']);
const BIG_ROAD = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const NO_GO_LAND = new Set(['military', 'railway', 'quarry', 'landfill', 'construction']);
const HOME = new Set(['house', 'residential', 'apartments', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'dormitory']);
const WORK_LAND = new Set(['industrial', 'garages', 'commercial', 'depot', 'brownfield']);
const WORK_BUILDING = new Set(['industrial', 'warehouse', 'garages', 'garage', 'hangar', 'service', 'storage_tank', 'shed', 'manufacture', 'barn']);

/** A seeded random 0…1 (mulberry32): the same seed, the same world. */
export function seeded(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function projector(c) {
  const k = Math.cos(c.lat * Math.PI / 180);
  return {
    to: (lat, lon) => ({x: (lon - c.lon) * 111320 * k, y: (lat - c.lat) * 110540}),
    back: p => ({lat: c.lat + p.y / 110540, lon: c.lon + p.x / (111320 * k)}),
  };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
const outerRing = o => (Array.isArray(o.latlngs?.[0]?.[0]) ? o.latlngs[0] : o.latlngs);
function centroid(pts) { const n = pts.length || 1; return {x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n}; }
const isPrivate = t => ['private', 'no', 'customers'].includes(t.access);

/** The map's objects → what the layout needs, in metres around the centre. */
export function survey(objects, center) {
  const P = projector(center);
  const walk = [], walkStreet = [], blockLines = [], blockAreas = [], homes = [], work = [], marks = [];
  for (const o of objects || []) {
    const t = o.tags || {};
    const pts = o.shape === 'point' ? [P.to(o.latlngs[0], o.latlngs[1])] : (outerRing(o) || []).map(([la, lo]) => P.to(la, lo));
    if (!pts.length) continue;
    if (o.shape === 'line') {
      if (t.railway && !['abandoned', 'disused', 'razed'].includes(t.railway)) blockLines.push({pts, gap: AROUND.railGapM});
      else if (BIG_ROAD.has(t.highway)) blockLines.push({pts, gap: AROUND.roadGapM});
      else if (t.waterway) blockLines.push({pts, gap: 8});
      else if (WALK.has(t.highway) && !isPrivate(t) && !t.tunnel) { walk.push(pts); walkStreet.push(!PATHLIKE.has(t.highway)); }
      continue;
    }
    if (o.shape === 'area') {
      if (t.natural === 'water' || t.natural === 'wetland' || t.waterway || NO_GO_LAND.has(t.landuse) || t.aeroway === 'runway' || isPrivate(t)) blockAreas.push(pts);
      if (t.building) {
        const c = centroid(pts);
        if (HOME.has(t.building) || (t.building === 'yes')) homes.push({...c, sure: HOME.has(t.building)});
        if (WORK_BUILDING.has(t.building)) work.push({...c, what: 'building'});
      }
      if (t.landuse === 'residential') homes.push({...centroid(pts), area: pts});
      if (WORK_LAND.has(t.landuse)) work.push({...centroid(pts), area: pts, what: t.landuse});
      if (t.amenity === 'parking') work.push({...centroid(pts), area: pts, what: 'parking'});
    } else if (t.amenity === 'parking' || t.amenity === 'fuel') work.push({...pts[0], what: t.amenity});
    // a legend's landmark a passer-by can see (owner 2027-01-02): a bus stop, a named thing (a shop, a monument…)
    if (o.shape === 'point') { const w = landmarkWord(t); if (w) marks.push({...pts[0], word: w}); }
  }
  // a home building counts once a residential land is around it, or when it says it is a home (OpenFreeMap: «yes»)
  const lands = homes.filter(h => h.area);
  const houses = homes.filter(h => !h.area).filter(h => h.sure || lands.some(l => inRing(h, l.area)) || !lands.length);
  return {P, walk, walkStreet, blockLines, blockAreas, houses, lands, work, marks};
}

const LANDMARK_KIND = {bus_stop: 'остановка', platform: 'остановка', bench: 'скамейка', fountain: 'фонтан', post_box: 'почтовый ящик',
  drinking_water: 'колонка', waste_basket: null, memorial: 'памятная доска', monument: 'памятник', playground: 'детская площадка'};
function landmarkWord(t) {
  const kind = LANDMARK_KIND[t.highway] ?? LANDMARK_KIND[t.public_transport] ?? LANDMARK_KIND[t.amenity] ?? LANDMARK_KIND[t.historic] ?? LANDMARK_KIND[t.leisure];
  if (t.name && String(t.name).length <= 40) return kind ? `${kind} «${t.name}»` : `«${t.name}»`;
  return kind || '';
}

/**
 * Landmarks a legend can name (owner 2027-01-02): the junctions of walkable ways — a node two ways share (OSM keeps the
 * shared node; vector tiles round it, so 2 m is «the same») — on a fit candidate point, so every filter holds there too.
 * Words after the IOF control descriptions: «перекрёсток дорожек / улиц / улицы и дорожки». The Broker's full map adds more.
 */
export function junctions(s, pool) {
  const seen = new Map();
  s.walk.forEach((line, i) => {
    const keys = new Set();
    for (const p of line) { const k = `${Math.round(p.x / 2)}:${Math.round(p.y / 2)}`; if (keys.has(k)) continue; keys.add(k);
      const got = seen.get(k) || {p, lines: new Set()}; got.lines.add(i); seen.set(k, got); }
  });
  const out = [];
  for (const {p, lines} of seen.values()) {
    if (lines.size < 2 || !pool.some(q => dist(q, p) <= 10) || out.some(o => dist(o, p) < 20)) continue;
    const st = [...lines].map(i => s.walkStreet[i]);
    out.push({...p, word: st.every(Boolean) ? 'перекрёсток улиц' : st.some(Boolean) ? 'перекрёсток улицы и дорожки' : 'перекрёсток дорожек'});
  }
  // and the things a passer-by sees, on a fit point too
  for (const m of s.marks || []) if (pool.some(q => dist(q, m) <= 12) && !out.some(o => dist(o, m) < 20)) out.push(m);
  return out;
}

/**
 * A legend to a target (lat/lon): from the start, each leg 60–130 m to the landmark that brings the player nearest the
 * target, until the target itself is within a leg; at most 3 control points. No landmark fits — the leg ends at a plain
 * control point on the straight line's nearest fit spot (`spots`), named «контрольная точка». → [{lat, lon, word}] (КП).
 */
export function azimuthLegs(start, target, marks, spots = []) {
  const L = AROUND.legs, km = (a, b) => Math.hypot((b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), (b.lat - a.lat) * 110540);
  const out = []; let cur = start;
  while (km(cur, target) > L.maxM && out.length < L.most) {
    const fit = (list, lo, hi) => list.filter(m => { const d = km(cur, m); return d >= lo && d <= hi && km(m, target) < km(cur, target) - 25; })
      .sort((a, b) => km(a, target) - km(b, target))[0];
    // a real landmark first, even a bit shorter or longer (40–160 m); a plain point only where none is in reach
    const next = fit(marks, L.minM, L.maxM) || fit(marks, 40, 160) || (() => { const s = fit(spots, L.minM, L.maxM); return s && {...s, word: 'контрольная точка'}; })();
    if (!next) break;
    out.push({lat: next.lat, lon: next.lon, word: next.word}); cur = next;
  }
  return out;
}

/** Candidate points on walkable ways inside the world circle, away from every danger. */
export function candidates(s) {
  const out = [];
  for (const line of s.walk) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], len = dist(a, b);
      for (let d = 0; d < len; d += AROUND.stepM) {
        const p = {x: a.x + (b.x - a.x) * d / len, y: a.y + (b.y - a.y) * d / len};
        if (Math.hypot(p.x, p.y) > AROUND.radiusM) continue;
        if (s.blockLines.some(l => l.pts.some((q, j) => j > 0 && segDist(p, l.pts[j - 1], q) < l.gap))) continue;
        if (s.blockAreas.some(r => inRing(p, r))) continue;
        if (out.some(q => dist(q, p) < 8)) continue;
        out.push(p);
      }
    }
  }
  return out;
}

function pickSpread(pool, n, rnd, gap) {
  const left = [...pool], got = [];
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; } // Fisher–Yates
  for (const p of left) { if (got.every(q => dist(q, p) >= gap)) got.push(p); if (got.length === n) break; }
  return got.length === n ? got : null;
}
const DIRS = ['восточнее', 'северо-восточнее', 'севернее', 'северо-западнее', 'западнее', 'юго-западнее', 'южнее', 'юго-восточнее'];
/** «северо-восточнее» — where b lies from a, in words. */
export function direction(a, b) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  return DIRS[((Math.round(ang / 45) % 8) + 8) % 8];
}

/**
 * The layout of «Кордон» around the centre → {ok, places: {id: {lat, lon}}, where: {campWhere, sigWhere, mechWhere},
 * report: {homes, work, points}} or {ok: false, reason: 'few-ways' | 'no-village' | 'no-work'}.
 */
export function layoutKordon(objects, center, seed = 1) {
  const rnd = seeded(seed);
  const s = survey(objects, center);
  const pool = candidates(s);
  if (pool.length < 30) return {ok: false, reason: 'few-ways', report: {points: pool.length}};
  const V = AROUND.village, W = AROUND.work;
  const homesNear = p => s.houses.filter(h => dist(h, p) <= V.homesM).length + 3 * s.lands.filter(l => inRing(p, l.area)).length;
  const workAt = p => s.work.find(w => (w.area && inRing(p, w.area)) || dist(w, p) <= W.nearM);
  const workNear = p => s.work.filter(w => (w.area && inRing(p, w.area)) || dist(w, p) <= W.nearM).length;
  const roomy = (p, r) => pool.filter(q => dist(q, p) <= r - AROUND.zoneM).length >= 8; // room for four points
  // ranked choices (the best first, ties broken by the seed); the first village + work place whose points all fit wins
  const ranked = (list, score) => list.map(p => ({p, score: score(p) + rnd() * 0.5})).sort((a, b) => b.score - a.score);
  const spaced = (list, gap, n) => { const got = []; for (const c of list) { if (got.every(g => dist(g.p, c.p) >= gap)) got.push(c); if (got.length === n) break; } return got; };
  const villages = spaced(ranked(pool.filter(p => { const r = Math.hypot(p.x, p.y); return r >= V.minM && r <= V.maxM && roomy(p, V.radiusM); }), homesNear), 40, 12)
    .filter(c => homesNear(c.p) >= V.minHomes);
  if (!villages.length) return {ok: false, reason: 'no-village', report: {points: pool.length, homes: Math.max(0, ...pool.map(homesNear))}};
  let found = null;
  for (const vc of villages) {
    const village = vc.p;
    const works = spaced(ranked(pool.filter(p => { const d = dist(p, village); return d >= W.minM && d <= W.maxM && Math.hypot(p.x, p.y) >= 60 && roomy(p, W.radiusM); }),
      p => workNear(p) * 2 - homesNear(p) * 0.2), 40, 6);
    for (const wc of works) {
      const atp = wc.p;
      const vp = pickSpread(pool.filter(q => dist(q, village) <= V.radiusM - AROUND.zoneM - 5), 3, rnd, AROUND.pointGapM);
      const wp = pickSpread(pool.filter(q => dist(q, atp) <= W.radiusM - AROUND.zoneM - 5 && dist(q, village) > V.radiusM + 30), 4, rnd, AROUND.pointGapM);
      const mech = pickSpread(pool.filter(q => { const d = dist(q, atp); return d > W.radiusM - 20 && d < W.radiusM + 50 && dist(q, village) > V.radiusM + 30; }), 1, rnd, 0);
      // the checkpoint on the way in: just outside the village, the nearest to the player, away from the work place
      // D-115: the village is found by its search sectors — the blockpost stands outside them, else the arrow is out at once
      const vc = sectorCover({kind: 'circle', ...s.P.back(village), radiusM: V.radiusM}, 'layout').cells;
      const post = pool.filter(q => { const d = dist(q, village); return d > V.radiusM + 35 && d < V.radiusM + 400 && dist(q, atp) > W.radiusM + 20 && sectorDistance(vc, s.P.back(q)) > 20; })
        .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
      // the old shelter with the safe and the hot source: out in the open, 150–400 m from the village, apart from all else
      const away = q => dist(q, village) > V.radiusM + 40 && dist(q, atp) > W.radiusM + 40 && dist(q, post || q) > 60;
      const outer = pool.filter(q => { const d = dist(q, village); return d >= AROUND.outer.minM && d <= AROUND.outer.maxM && away(q); });
      // owner 2027-01-01, the caches ladder: on the map → by the arrow (a locked crate) → by the arrow (an empty one) → …
      // → the beacon by the detector; every point 100 m from every other, so no two answer at once
      const apart = (q, got) => got.every(o => dist(o, q) >= AROUND.outer.gapM);
      const got = [];
      const one = list => { const p = pickSpread(list.filter(q => apart(q, got)), 1, rnd, 0)?.[0]; if (p) got.push(p); return p; };
      const safeSpot = one(outer), source = safeSpot && one(outer);
      const first = source && one(pool.filter(q => { const d = dist(q, village); return d >= AROUND.firstM[0] && d <= AROUND.firstM[1] && away(q); }));
      const crate = first && one(outer), empty = crate && one(outer);
      const beacon = empty && vp && one(outer.filter(q => dist(q, vp[0]) <= AROUND.beaconM));
      if (vp && wp && mech && post && beacon) { found = {village, atp, vp, wp, mech, post, safeSpot, source, first, crate, empty, beacon, homes: homesNear(village), work: workNear(atp) ? workAt(atp)?.what || 'work' : 'open'}; break; }
    }
    if (found) break;
  }
  if (!found) return {ok: false, reason: 'few-ways', report: {points: pool.length, homes: homesNear(villages[0].p)}};
  const {village, atp, vp, wp, mech, safeSpot, source, first, crate, empty, beacon} = found;
  const postPool = [found.post], best = {homes: found.homes}, wbest = {kind: found.work};
  const [camp, stash, local] = vp, [sci, zp1, zp3, zp4] = wp;
  const pt = p => { const g = s.P.back(p); return {lat: +g.lat.toFixed(6), lon: +g.lon.toFixed(6)}; };
  const places = {village: pt(village), atp: pt(atp), post: pt(postPool[0]), soldier: pt(postPool[0]), camp: pt(camp), trader: pt(camp),
    stash: pt(stash), lhome: pt(local), local: pt(local), safe: pt(safeSpot), signal: pt(source),
    hide1: pt(first), hide2: pt(crate), hide3: pt(empty), beacon: pt(beacon),
    sci: pt(sci), zp1: pt(zp1), zp3: pt(zp3), zp4: pt(zp4), mech: pt(mech[0])};
  // D-110 «другое место»: two spare spots per point, on the same ways and by the same rules as the point itself
  const taken = [camp, stash, local, sci, zp1, zp3, zp4, mech[0], safeSpot, source, postPool[0], first, crate, empty, beacon];
  const spare = (p, rule) => pickSpread(pool.filter(q => { const d = dist(q, p); return d >= 30 && d <= 150 && rule(q) && taken.every(o => dist(o, q) >= 25); }), 2, rnd, 30)
    ?? pickSpread(pool.filter(q => { const d = dist(q, p); return d >= 30 && d <= 150 && rule(q) && taken.every(o => dist(o, q) >= 25); }), 1, rnd, 30) ?? [];
  const inVillage = q => dist(q, village) <= V.radiusM - AROUND.zoneM - 5;
  const inWork = q => dist(q, atp) <= W.radiusM - AROUND.zoneM - 5 && dist(q, village) > V.radiusM + 30;
  const outer = q => { const d = dist(q, village); return d >= AROUND.outer.minM && d <= AROUND.outer.maxM && dist(q, atp) > W.radiusM + 40; };
  const vcells = sectorCover({kind: 'circle', ...s.P.back(village), radiusM: V.radiusM}, 'layout').cells;
  const outPost = q => dist(q, village) > V.radiusM + 35 && sectorDistance(vcells, s.P.back(q)) > 20;
  const alternates = {camp: spare(camp, inVillage), stash: spare(stash, inVillage), lhome: spare(local, inVillage),
    zp1: spare(zp1, inWork), zp3: spare(zp3, inWork), zp4: spare(zp4, inWork), safe: spare(safeSpot, outer), signal: spare(source, outer), post: spare(postPool[0], outPost),
    hide2: spare(crate, outer), hide3: spare(empty, outer), beacon: spare(beacon, q => outer(q) && dist(q, camp) <= AROUND.beaconM)};
  for (const k of Object.keys(alternates)) alternates[k] = alternates[k].map(pt);
  // the practice range: as many spots as fit (8 … 3), apart from the story and from each other; short — the rest repeat
  const P_ = AROUND.practice;
  const rangePool = pool.filter(q => { const d = dist(q, village); return d >= P_.minM && d <= P_.maxM && dist(q, atp) > W.radiusM + 40 && taken.every(o => dist(o, q) >= AROUND.outer.gapM); });
  let prac = [];
  for (let n = P_.n; n >= P_.min && !prac.length; n--) prac = pickSpread(rangePool, n, rnd, P_.gapM) ?? [];
  if (!prac.length) prac = [safeSpot, source, crate, empty]; // a cramped place: the board reuses the story's outer points
  for (let i = 0; i < P_.n; i++) { places[`pr${i + 1}`] = pt(prac[i % prac.length]); places[`pd${i + 1}`] = places[`pr${i + 1}`]; }
  // the legends of «от дома на азимут»: КП «pk1a…pk8d»; an unused КП stands at its cache (it is never switched on)
  const marks = junctions(s, pool).map(m => ({...pt(m), word: m.word})), plain = pool.map(pt);
  const legs = prac.map(q => azimuthLegs(pt(camp), pt(q), marks, plain));
  for (let i = 0; i < P_.n; i++) for (let k = 0; k < AROUND.legs.most; k++) places[`pk${i + 1}${'abcd'[k]}`] = legs[i % prac.length][k] ? {lat: legs[i % prac.length][k].lat, lon: legs[i % prac.length][k].lon} : places[`pr${i + 1}`];
  const mid = p => (dist(p, village) < 25 ? 'в самом центре деревни' : `${direction(village, p)} центра деревни`);
  return {ok: true, places, alternates,
    where: {campWhere: `${mid(camp)}, у дорожки`, sigWhere: `${direction(village, source)} деревни, метрах в ${Math.round(dist(village, source) / 50) * 50}`, mechWhere: `${direction(atp, mech[0])} АТП, у края`,
      beaconWhere: `${direction(village, beacon)} деревни, метрах в ${Math.round(dist(village, beacon) / 50) * 50}`, stashCell: sectorCode({kind: 'circle', ...pt(stash), radiusM: AROUND.zoneM}),
      ...practiceVars(pt(village), pt(camp), prac.map(pt), legs)},
    report: {homes: best.homes, work: wbest.kind, points: pool.length, villageM: Math.round(Math.hypot(village.x, village.y)), workM: Math.round(dist(village, atp))}};
}

/**
 * The board's words for its spots (owner 2027-01-02), lists of one line per spot: «prProj» — from the trader's house,
 * «азимут:метры» (a projection), «prWords» — «северо-восточнее деревни, метрах в 250», «prCount» — how many are distinct.
 */
export function practiceVars(village, camp, spots, legs = spots.map(() => [])) {
  const xy = (o, p) => ({x: (p.lon - o.lon) * 111320 * Math.cos(o.lat * Math.PI / 180), y: (p.lat - o.lat) * 110540});
  const leg = (a, b) => { const v = xy(a, b); return `${(Math.round(((Math.atan2(v.x, v.y) * 180 / Math.PI) + 360) % 360 / 5) * 5) % 360}:${Math.round(Math.hypot(v.x, v.y) / 10) * 10}`; };
  const proj = spots.map(p => leg(camp, p));
  // «prLegs»: per spot «азимут:метры:ориентир|…|азимут:метры» — from the trader's house through the КП to the cache
  // a legend whose last leg is still long (a river, a fence between) is left empty: that spot is not for the projection
  const far = (a, b) => Math.hypot(xy(a, b).x, xy(a, b).y) > AROUND.legs.maxM + 20;
  const prLegs = spots.map((p, i) => { const pts = [camp, ...legs[i], p]; return far(pts.at(-2), p) ? '' : pts.slice(1).map((q, k) => `${leg(pts[k], q)}${k < legs[i].length ? `:${legs[i][k].word}` : ''}`).join('|'); });
  const words = spots.map(p => { const v = xy(village, p); return `${direction({x: 0, y: 0}, v)} деревни, метрах в ${Math.round(Math.hypot(v.x, v.y) / 50) * 50}`; });
  // lists, one line per spot: a text variable holds 200 signs, a list 200 lines (format.js)
  return {prProj: proj, prWords: words, prCount: spots.length, prLegs};
}

/** The grid sector (GH7, «лист u1pf · сектор 4mm» as on the map's grid) of a place's centre — a cipher note names it (owner 2027-01-01). */
export function sectorCode(place) {
  const c = centreOf(place);
  return Geohash.encode(c.lat, c.lon, 7);
}

/** A «Кордон» template (meta generator kordon-v1) + a layout → the player's own quest: places, words, a fresh id. */
export function applyKordon(template, layout, {id = 'q-kordon-here', title = 'Кордон · вокруг меня'} = {}) {
  const q = structuredClone(template);
  // every place of the template moves, or nothing is made: no zone may stay at the template's own spot
  const left = [...(q.zones || []), ...(q.characters || [])].map(o => o.id).filter(i => !layout.places[i]);
  if (left.length) throw new Error(`the template has places the layout does not know: ${left.join(', ')}`);
  const circle = (p, r) => ({kind: 'circle', lat: p.lat, lon: p.lon, radiusM: r, playerRadiusM: 15, exitBufferPct: 15});
  for (const z of q.zones || []) {
    const p = layout.places[z.id];
    z.place = circle(p, z.id === 'village' ? AROUND.village.radiusM : z.id === 'atp' ? AROUND.work.radiusM : AROUND.zoneM);
  }
  for (const c of q.characters || []) c.place = circle(layout.places[c.id], AROUND.zoneM);
  for (const v of q.vars || []) if (layout.where[v.id] !== undefined) v.initial = layout.where[v.id];
  // «Не могу подойти → другое место» (D-110): spare spots, and the people who stand at a point move with it
  const CARRIES = {post: ['soldier'], camp: ['trader'], lhome: ['local'], safe: ['local']};
  for (const z of q.zones || []) {
    const alt = layout.alternates?.[z.id];
    if (alt?.length) z.alternates = alt; else delete z.alternates;
    const with_ = (CARRIES[z.id] || []).filter(c => (q.characters || []).some(ch => ch.id === c));
    if (alt?.length && with_.length) z.carries = with_;
  }
  if (q.settings) delete q.settings.areas; // the Brand map is not here: the light map of the place serves
  q.id = id; q.title = title;
  return q;
}

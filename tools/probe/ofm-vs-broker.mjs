// D-066 probe (owner 2026-12-14): is the Radar Fox placement good enough on OpenFreeMap vector tiles?
// Offline evaluation against a reference (industry practice for a cheap fast method): for every Broker area
//   A — Radar Fox's own candidate pool and seeded selection, fed with OpenFreeMap tiles of the area (what a phone gets
//       in seconds anywhere on the planet; classes only, no access / entrances);
//   B — every point A picked is checked by Radar Fox's hard filter on Broker's full OSM data of the same area
//       (public walkable way, not private, not inside a building / water / industrial / military, ≥ 10 m from
//       buildings, ≥ 15 m from entrances, ≥ 12 m from railways).
// Metrics: precision (A's picks B accepts), rejection reasons, recall (B's own candidates A also has), offset (metres
// from A's pick to Broker's nearest public way). Not game code: runs in GitHub Actions (the sandbox cannot reach the
// tiles nor Broker). Git gets numbers and words only; the points (public map places) go to a KML artifact.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import vm from 'node:vm';
import {createAreaSource, BROKER_MIRRORS} from '../../public/map/areas.js';
import {createOfmLoader, decodeTile, tilesFor, objectsFromFeatures, OFM_TILEJSON} from '../../public/map/ofm.js';

const OUT = new URL('../../reports/probe/', import.meta.url).pathname;
mkdirSync(OUT, {recursive: true});
const SEEDS = Number(process.env.SEEDS || 300);
const ON_PATH_M = 8; // a pick farther from any public way of the reference is «not on a public path»

// --- Radar Fox's algorithm, as it is (vm context with the two helpers it takes from app.js) -----------------------
function radarFox() {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ctx = vm.createContext({
    console, Math, Number, Object, Array, Set, Map, JSON, Error, String, Boolean, structuredClone,
    rfText: (_k, s, ...a) => String(s).replace(/\{(\d+)\}/g, (_, i) => a[i]),
    geoDistance(a, b) {
      const rad = Math.PI / 180, lat1 = a.lat * rad, lat2 = b.lat * rad, dlat = lat2 - lat1, dlon = (b.lon - a.lon) * rad;
      const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dlon / 2) ** 2;
      return 6371000 * 2 * Math.asin(Math.sqrt(clamp(h, 0, 1)));
    },
  });
  ctx.globalThis = ctx;
  vm.runInContext(readFileSync(new URL('./vendor/rf-gis.js', import.meta.url), 'utf8'), ctx);
  return ctx;
}
const RF = radarFox();

const way = (id, tags, latlngs) => ({type: 'way', id, tags, geometry: latlngs.map(([lat, lon]) => ({lat, lon}))});
const outer = o => (Array.isArray(o.latlngs[0]?.[0]) ? o.latlngs[0] : o.latlngs);

/** Broker's area elements (Overpass «out geom») → Radar Fox's ways, blockers, railways, entrances. */
function fromBroker(area) {
  const ways = (area.elements || []).filter(e => e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length >= 2)
    .map(e => ({type: 'way', id: e.id, tags: e.tags || {}, geometry: e.geometry.map(p => ({lat: p.lat, lon: p.lon}))}));
  const entrances = (area.elements || []).filter(e => e.type === 'node' && e.tags?.entrance && e.tags.entrance !== 'no' && Number.isFinite(e.lat));
  return {ways, entrances};
}
/** OpenFreeMap objects → the same shapes (lines → ways; areas → closed ways by their outer ring). No entrances. */
function fromOfm(objects) {
  const ways = [];
  let n = 0;
  for (const o of objects) {
    if (o.shape === 'line') ways.push(way(++n, o.tags, o.latlngs));
    else if (o.shape === 'area') ways.push(way(++n, o.tags, outer(o)));
  }
  return {ways, entrances: []};
}

/** Radar Fox's buildGisCandidatePool on ready geometry (its own filters, sampling and scoring). */
function pool({ways, entrances}, center, scenario, bounds) {
  const paths = ways.filter(RF.isWalkableWay), blockers = ways.filter(RF.isBlockerPolygon), railways = ways.filter(RF.isRailway);
  const rejected = {}, raw = [], seen = new Set();
  for (const [index, w] of paths.entries()) {
    for (const p of RF.sampleWayCandidates(w)) RF.addCandidate(raw, seen, center, w, p, index, rejected, blockers, railways, scenario, entrances, bounds);
  }
  const candidates = raw.map(c => ({lat: c.lat, lon: c.lon, osmWayId: c.osm.id, highway: c.osm.highway, surface: c.osm.surface,
    gisScore: c.baseScore, distanceFromStart: c.distanceFromShelterM, entrancePenalty: 0, reason: c.reason}));
  return {candidates, summary: {rejected}, paths, blockers, railways, entrances};
}

/** The reference verdict for one point: null = accepted, else the reason. */
function verdict(p, ref) {
  let near = Infinity, nearPrivate = Infinity;
  for (const w of ref.allWalk) {
    const g = w.geometry;
    let d = Infinity;
    for (let i = 1; i < g.length; i++) d = Math.min(d, RF.pointSegmentDistanceM(p, g[i - 1], g[i]));
    if (RF.isWalkableWay(w)) near = Math.min(near, d); else nearPrivate = Math.min(nearPrivate, d);
  }
  if (near > ON_PATH_M) return {reason: nearPrivate <= ON_PATH_M ? 'PRIVATE_WAY' : 'NOT_ON_PUBLIC_PATH', offset: near};
  const blocked = RF.blockerReason(p, ref.blockers, ref.railways) || RF.gisExtraBlockReason(p, ref.blockers, ref.entrances);
  return {reason: blocked, offset: near};
}

const geo = (a, b) => RF.geoDistance(a, b);

async function main() {
  // LOCAL_PACK=file.json — a sanity run in the sandbox: one Broker area judged against itself (A = B must be ~100 %)
  const local = process.env.LOCAL_PACK ? JSON.parse(readFileSync(process.env.LOCAL_PACK, 'utf8')) : null;
  const areas = local ? [{id: local.id, name: local.id, bbox: local.bbox}] : await createAreaSource().list();
  const client = local ? null : await (await import('../../public/vendor/gamegis-client.js')).createTileClient({mirrors: [...BROKER_MIRRORS]});
  const ofm = createOfmLoader();
  const tj = local ? {} : await (await fetch(OFM_TILEJSON)).json();
  const ofmVersion = local ? 'self' : String(tj.tiles?.[0] || '').match(/\/(\d{8}_\d{6}_\w+)\//)?.[1] || tj.version || '?';
  const report = {checkedAt: new Date().toISOString(), seeds: SEEDS, onPathM: ON_PATH_M, ofmVersion, areas: []};
  const placemarks = [];
  for (const a of areas) {
    const raw = local || await client.getFullArea(a.id).catch(error => ({error}));
    if (raw.error || !raw.elements) { report.areas.push({id: a.id, error: String(raw.error?.message || 'no elements')}); continue; }
    const b = a.bbox;
    const center = {lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2};
    // the test circle: up to 1 km, but inside the area (Broker's data must cover every pick to judge it)
    const half = Math.min(geo(center, {lat: b.north, lon: center.lon}), geo(center, {lat: center.lat, lon: b.east}));
    const scenario = {inner: 30, outer: Math.max(60, Math.min(1000, Math.floor(half) - 15)), foxes: [{id: 'f1'}], minimumDistance: 5};
    const bounds = {bottom: b.south, top: b.north, left: b.west, right: b.east};
    const ref = fromBroker(raw);
    const refPool = pool(ref, center, scenario, bounds);
    const reference = {blockers: refPool.blockers, railways: refPool.railways, entrances: ref.entrances,
      allWalk: ref.ways.filter(w => ['footway', 'path', 'pedestrian', 'living_street', 'track', 'steps'].includes(String(w.tags.highway)))};
    const test = local ? ref : fromOfm(await ofm.load({south: b.south, west: b.west, north: b.north, east: b.east}));
    const testPool = pool(test, center, scenario, bounds);
    const reasons = {}; let ok = 0, picks = 0, failedSelect = 0; const offsets = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      let sel;
      try { sel = RF.selectGisFoxes({candidates: testPool.candidates, summary: {}}, scenario, seed, []); } catch { failedSelect++; continue; }
      for (const p of sel) {
        picks++;
        const v = verdict(p, reference);
        offsets.push(Math.round(v.offset * 10) / 10);
        if (!v.reason) ok++; else reasons[v.reason] = (reasons[v.reason] || 0) + 1;
        if (seed <= 60) placemarks.push({area: a.id, lat: p.lat, lon: p.lon, ok: !v.reason, why: v.reason || 'OK', seed});
      }
    }
    // recall: Broker's own candidates that the tiles also offer (within 10 m)
    const near10 = c => testPool.candidates.some(t => Math.abs(t.lat - c.lat) < 0.0002 && Math.abs(t.lon - c.lon) < 0.0003 && geo(t, c) <= 10);
    const sample = refPool.candidates.filter((_, i) => i % Math.max(1, Math.floor(refPool.candidates.length / 400)) === 0);
    const recall = sample.length ? Math.round(1000 * sample.filter(near10).length / sample.length) / 10 : null;
    offsets.sort((x, y) => x - y);
    const q = f => (offsets.length ? offsets[Math.min(offsets.length - 1, Math.floor(f * offsets.length))] : null);
    report.areas.push({id: a.id, name: a.name, brokerData: raw.dataTimestamp || null, radiusM: scenario.outer,
      brokerCandidates: refPool.candidates.length, ofmCandidates: testPool.candidates.length,
      picks, accepted: ok, precisionPct: picks ? Math.round(1000 * ok / picks) / 10 : null, rejected: reasons, failedSelect,
      recallPct: recall, offsetM: {median: q(0.5), p90: q(0.9), max: offsets.at(-1) ?? null},
      ofmRejectedByRF: testPool.summary.rejected, brokerRejectedByRF: refPool.summary.rejected});
    console.log(`${a.id}: picks ${picks}, accepted ${ok} (${report.areas.at(-1).precisionPct}%), reasons ${JSON.stringify(reasons)}, recall ${recall}%`);
  }
  const all = report.areas.filter(x => x.picks);
  const P = all.reduce((s, x) => s + x.picks, 0), OK = all.reduce((s, x) => s + x.accepted, 0);
  report.total = {areas: all.length, picks: P, accepted: OK, precisionPct: P ? Math.round(1000 * OK / P) / 10 : null};
  const json = JSON.stringify(report, null, 2);
  if (/\d+\.\d{5,}/.test(json)) throw new Error('report contains coordinate-like numbers');
  writeFileSync(`${OUT}ofm-vs-broker.json`, json + '\n');
  // the points for the owner's eyes (an artifact, never Git): green accepted, red rejected with the reason
  const esc = s => String(s).replace(/[<&>]/g, c => ({'<': '&lt;', '&': '&amp;', '>': '&gt;'}[c]));
  const kml = ['<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>OpenFreeMap vs Broker — Radar Fox filter</name>',
    '<Style id="ok"><IconStyle><color>ff2f9e44</color></IconStyle></Style><Style id="no"><IconStyle><color>ff2a2ac9</color></IconStyle></Style>',
    ...placemarks.map(p => `<Placemark><name>${esc(p.why)}</name><description>${esc(p.area)} · seed ${p.seed}</description><styleUrl>#${p.ok ? 'ok' : 'no'}</styleUrl><Point><coordinates>${p.lon.toFixed(7)},${p.lat.toFixed(7)},0</coordinates></Point></Placemark>`),
    '</Document></kml>'];
  mkdirSync('/tmp/probe-artifact', {recursive: true}); // the workflow uploads this folder as an artifact
  writeFileSync('/tmp/probe-artifact/ofm-vs-broker.kml', kml.join('\n'));
  console.log(`TOTAL ${JSON.stringify(report.total)}`);
  console.log('REPORT ' + JSON.stringify(report)); // numbers only (checked above) — readable from the run log
}
await main();

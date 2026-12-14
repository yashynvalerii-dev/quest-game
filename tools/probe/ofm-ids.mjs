// D-071 probe (owner 2026-12-14): does an object of the OpenFreeMap tiles match the same object of Broker?
// For every Broker area: the objects of the OFM tiles (z14) vs Broker's full OSM elements of the area.
//   1. ids: does a tile feature carry an OSM id? Tried as is and as Planetiler/OpenMapTiles encodes it (osm id × 10 +
//      a type digit) — matched against Broker's node / way / relation ids;
//   2. place: objects without an id match — same class (building / water / park…) and the centre within a few metres
//      (areas also a similar size; points within 5 m) — the usual conflation of two copies of OSM.
// Not game code: runs in GitHub Actions (the sandbox cannot reach the tiles nor Broker). The log has numbers only.
import {createAreaSource, BROKER_MIRRORS} from '../../public/map/areas.js';
import {createOfmLoader, OFM_TILEJSON, tilesFor} from '../../public/map/ofm.js';

const R = 6371000, rad = Math.PI / 180;
const dist = (a, b) => {
  const x = (b[1] - a[1]) * rad * Math.cos((a[0] + b[0]) / 2 * rad), y = (b[0] - a[0]) * rad;
  return R * Math.hypot(x, y);
};
const centre = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
function areaM2(ring) {
  if (ring.length < 3) return 0;
  const lat0 = ring[0][0] * rad, k = R * rad;
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    s += (a[1] * Math.cos(lat0) * k) * (b[0] * k) - (b[1] * Math.cos(lat0) * k) * (a[0] * k);
  }
  return Math.abs(s / 2);
}
/** The class both sources share (what kind of thing it is), from OSM tags. */
function classOf(tags = {}) {
  if (tags.building) return 'building';
  if (tags.highway) return 'way';
  if (tags.railway) return 'rail';
  if (tags.natural === 'water' || tags.waterway || tags.water) return 'water';
  if (['park', 'garden', 'playground', 'pitch', 'sports_centre'].includes(tags.leisure)) return 'leisure';
  if (tags.landuse || ['wood', 'scrub', 'grassland'].includes(tags.natural)) return 'land';
  if (tags.amenity || tags.shop || tags.tourism || tags.historic) return 'poi';
  return null;
}

async function main() {
  const areas = await createAreaSource().list();
  const client = await (await import('../../public/vendor/gamegis-client.js')).createTileClient({mirrors: [...BROKER_MIRRORS]});
  const ofm = createOfmLoader();
  const tj = await (await fetch(OFM_TILEJSON)).json();
  const ofmVersion = String(tj.tiles?.[0] || '').match(/\/(\d{8}_\d{6}_\w+)\//)?.[1] || '?';
  const report = {checkedAt: new Date().toISOString(), ofmVersion, areas: []};
  for (const a of areas) {
    const raw = await client.getFullArea(a.id).catch(error => ({error}));
    if (raw.error || !raw.elements) { report.areas.push({id: a.id, error: String(raw.error?.message || 'no elements')}); continue; }
    // Broker: every element with a place
    const ids = {node: new Set(), way: new Set(), relation: new Set()};
    const ref = [];
    for (const e of raw.elements) {
      ids[e.type]?.add(e.id);
      const cls = classOf(e.tags);
      if (!cls) continue;
      if (e.type === 'node' && Number.isFinite(e.lat)) ref.push({cls, c: [e.lat, e.lon], m2: 0, key: `node/${e.id}`});
      else if (e.type === 'way' && e.geometry?.length) {
        const pts = e.geometry.map(p => [p.lat, p.lon]);
        ref.push({cls, c: centre(pts), m2: areaM2(pts), key: `way/${e.id}`});
      }
    }
    const b = a.bbox;
    const bounds = {south: b.south, west: b.west, north: b.north, east: b.east};
    if (tilesFor(bounds).length > 6) console.log(`${a.id}: ${tilesFor(bounds).length} tiles, the loader reads 6`);
    const objs = await ofm.load(bounds);
    // one object per tile feature id (a feature cut by a tile edge comes twice)
    const seen = new Map();
    for (const o of objs) {
      const k = o.id != null ? `${o.layer}/${o.id}` : o.key;
      const pts = o.shape === 'point' ? [o.latlngs] : (Array.isArray(o.latlngs[0]?.[0]) ? o.latlngs[0] : o.latlngs);
      const prev = seen.get(k);
      if (prev) prev.pts.push(...pts); else seen.set(k, {o, pts: [...pts]});
    }
    const byLayer = {};
    let idHit = {asIs: 0, div10: 0}, placeHit = 0, placeTried = 0, placeOffsets = [];
    const typeDigits = {};
    // a z14 tile is ~1.5 km wide: only what lies inside Broker's area can be compared (a 20 m margin from its edge)
    const inside = ([la, lo]) => la > b.south + 0.0002 && la < b.north - 0.0002 && lo > b.west + 0.0003 && lo < b.east - 0.0003;
    for (const [k, v] of [...seen]) if (!inside(centre(v.pts))) seen.delete(k);
    for (const {o, pts} of seen.values()) {
      const L = (byLayer[o.layer] ??= {objects: 0, withId: 0, idAsIs: 0, idDiv10: 0, placeTried: 0, placeHit: 0});
      L.objects++;
      if (o.id != null && o.id !== 0) {
        L.withId++;
        const n = Number(o.id);
        if (ids.way.has(n) || ids.node.has(n) || ids.relation.has(n)) { L.idAsIs++; idHit.asIs++; }
        const q = Math.floor(n / 10), d = n % 10;
        if (ids.way.has(q) || ids.node.has(q) || ids.relation.has(q)) {
          L.idDiv10++; idHit.div10++;
          const t = ids.node.has(q) ? 'node' : ids.way.has(q) ? 'way' : 'relation';
          typeDigits[`${d}→${t}`] = (typeDigits[`${d}→${t}`] || 0) + 1;
        }
      }
      // place: same class, centre near (and a similar size for areas)
      const cls = classOf(o.tags);
      if (!cls || cls === 'way' || cls === 'rail') continue; // lines are cut and joined differently — ids only
      L.placeTried++; placeTried++;
      const c = centre(pts), m2 = o.shape === 'area' ? areaM2(pts) : 0;
      let best = null;
      for (const r of ref) {
        if (r.cls !== cls) continue;
        if (Math.abs(r.c[0] - c[0]) > 0.0005 || Math.abs(r.c[1] - c[1]) > 0.0008) continue;
        const d = dist(r.c, c);
        const sizeOk = o.shape !== 'area' || !r.m2 || (m2 / r.m2 > 0.8 && m2 / r.m2 < 1.25);
        if ((o.shape === 'area' ? d <= 3 : d <= 5) && sizeOk && (!best || d < best.d)) best = {d, key: r.key};
      }
      if (best) { L.placeHit++; placeHit++; placeOffsets.push(Math.round(best.d * 10) / 10); }
    }
    placeOffsets.sort((x, y) => x - y);
    const all = [...seen.values()].length;
    const withId = Object.values(byLayer).reduce((s, l) => s + l.withId, 0);
    const pct = (x, y) => (y ? Math.round(1000 * x / y) / 10 : null);
    report.areas.push({id: a.id, brokerData: raw.dataTimestamp || null, ofmObjects: all, withIdPct: pct(withId, all),
      idMatchAsIsPct: pct(idHit.asIs, withId), idMatchDiv10Pct: pct(idHit.div10, withId), typeDigits,
      placeMatchPct: pct(placeHit, placeTried), placeTried, placeOffsetM: {median: placeOffsets[Math.floor(placeOffsets.length / 2)] ?? null, p90: placeOffsets[Math.floor(placeOffsets.length * 0.9)] ?? null},
      byLayer});
    console.log(`${a.id}: objects ${all}, with id ${pct(withId, all)}%, id match as is ${pct(idHit.asIs, withId)}%, ÷10 ${pct(idHit.div10, withId)}% ${JSON.stringify(typeDigits)}, by place ${pct(placeHit, placeTried)}% of ${placeTried}`);
  }
  const json = JSON.stringify(report);
  if (/\d+\.\d{5,}/.test(json)) throw new Error('report contains coordinate-like numbers');
  console.log('REPORT ' + json);
}
await main();

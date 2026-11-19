// Virtual player for the lab — ported from STALKER GPS src/services/devWalker.js (ADR-035/043/044, approved by the
// owner on the phone): walking at 5 km/h × multiplier along a heading, sliding along building and water outlines
// (bridges and paths over water are passable), and a reproducible GPS error model (seeded).
// Pure: no DOM. Local frame: metres {x: east, y: north} around an origin {lat, lon}.

export const WALK = Object.freeze({speedKmh: 5, multipliers: [0.5, 1, 1.5, 2, 5], turnStepDeg: 15, turnRateDegPerS: 45, sampleMs: 1000});

const M_PER_DEG_LAT = 110540;
export const toLocal = (o, p) => ({x: (p.lon - o.lon) * 111320 * Math.cos(o.lat * Math.PI / 180), y: (p.lat - o.lat) * M_PER_DEG_LAT});
export const toLatLon = (o, q) => ({lat: o.lat + q.y / M_PER_DEG_LAT, lon: o.lon + q.x / (111320 * Math.cos(o.lat * Math.PI / 180))});

/** Deterministic PRNG so a test walk can be replayed from its seed (STALKER mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function gauss(rand) { let u = 0, v = 0; while (u === 0) u = rand(); while (v === 0) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/** GPS error like a phone outdoors: a slowly wandering bias plus small jitter; accuracy follows the error. */
export function createGpsNoise({seed = 1, sigmaM = 3, tauS = 30, whiteM = 1, accMinM = 4, accMaxM = 8} = {}) {
  const rand = mulberry32(seed);
  let bx = gauss(rand) * sigmaM, by = gauss(rand) * sigmaM;
  return {
    next(dtS = 1) {
      const a = Math.exp(-Math.max(0, dtS) / Math.max(1, tauS));
      const s = sigmaM * Math.sqrt(Math.max(0, 1 - a * a));
      bx = a * bx + s * gauss(rand); by = a * by + s * gauss(rand);
      const ex = bx + gauss(rand) * whiteM, ey = by + gauss(rand) * whiteM;
      const accuracy = Math.min(accMaxM, Math.max(accMinM, Math.hypot(ex, ey) * 1.3 + accMinM * 0.5 + rand() * 1.5));
      return {ex, ey, accuracy: Math.round(accuracy * 10) / 10};
    },
  };
}

// Ways that make water passable (bridges, footbridges), half-widths in metres.
const PASSAGE_KINDS = {path: 2.5, street: 4, road: 6};

/** Obstacles from our object map (public/map/osm.js objects): buildings and water areas; paths/streets as passages. */
export function obstaclesFromObjects(objects, origin) {
  const out = [];
  out.passages = [];
  for (const o of objects || []) {
    const hw = PASSAGE_KINDS[o.kind];
    if (hw && o.shape === 'line') {
      const pts = o.latlngs.map(([lat, lon]) => toLocal(origin, {lat, lon}));
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        out.passages.push({a, b, hw, minX: Math.min(a.x, b.x) - hw, maxX: Math.max(a.x, b.x) + hw, minY: Math.min(a.y, b.y) - hw, maxY: Math.max(a.y, b.y) + hw});
      }
    }
    if (o.shape !== 'area' || (o.kind !== 'building' && o.kind !== 'water')) continue;
    if (o.tags?.building === 'roof' || o.tags?.layer < 0) continue; // a roof or something underground does not block
    const rings = o.type === 'relation' ? o.latlngs.slice(0, 1) : [o.latlngs];
    for (const ring of rings) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      const pts = ring.map(([lat, lon]) => toLocal(origin, {lat, lon}));
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
      out.push({kind: o.kind, key: o.key, pts, minX, minY, maxX, maxY});
    }
  }
  return out;
}

export function insidePolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (((a.y > p.y) !== (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-12) + a.x)) inside = !inside;
  }
  return inside;
}
function onPassage(p, passages) {
  for (const s of passages || []) {
    if (p.x < s.minX || p.x > s.maxX || p.y < s.minY || p.y > s.maxY) continue;
    const vx = s.b.x - s.a.x, vy = s.b.y - s.a.y, l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - s.a.x) * vx + (p.y - s.a.y) * vy) / l2)) : 0;
    if (Math.hypot(s.a.x + vx * t - p.x, s.a.y + vy * t - p.y) <= s.hw) return true;
  }
  return false;
}
function blockerAt(p, obstacles) {
  for (const o of obstacles) {
    if (p.x < o.minX || p.x > o.maxX || p.y < o.minY || p.y > o.maxY) continue;
    if (insidePolygon(p, o.pts)) {
      if (o.kind === 'water' && onPassage(p, obstacles.passages)) continue; // on a bridge
      return o;
    }
  }
  return null;
}
function nearestEdgeDir(p, pts) {
  let best = null, bestD = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const vx = b.x - a.x, vy = b.y - a.y, len2 = vx * vx + vy * vy;
    if (!len2) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
    const d = Math.hypot(a.x + vx * t - p.x, a.y + vy * t - p.y);
    if (d < bestD) { bestD = d; const len = Math.sqrt(len2); best = {x: vx / len, y: vy / len}; }
  }
  return best;
}

/** One step: free space — move; into an obstacle — slide along its nearest edge; blocked — stay. Inside one — walk out. */
export function stepWithSliding(pos, dx, dy, obstacles) {
  if (blockerAt(pos, obstacles)) return {pos: {x: pos.x + dx, y: pos.y + dy}, blocked: false, slid: false};
  const target = {x: pos.x + dx, y: pos.y + dy};
  const hit = blockerAt(target, obstacles);
  if (!hit) return {pos: target, blocked: false, slid: false};
  const dir = nearestEdgeDir(pos, hit.pts);
  if (dir) {
    const along = dx * dir.x + dy * dir.y;
    const slide = {x: pos.x + dir.x * along, y: pos.y + dir.y * along};
    if (Math.abs(along) > 1e-6 && !blockerAt(slide, obstacles)) return {pos: slide, blocked: false, slid: true, obstacle: hit.kind};
  }
  return {pos: {...pos}, blocked: true, slid: false, obstacle: hit.kind};
}

/** Movement for dtS seconds at speedMps along headingDeg (0 = north, clockwise), sub-stepped for thin walls. */
export function walk(pos, headingDeg, speedMps, dtS, obstacles, maxStepM = 0.5) {
  const dist = Math.max(0, speedMps * dtS);
  const n = Math.max(1, Math.ceil(dist / maxStepM));
  const r = headingDeg * Math.PI / 180, sx = Math.sin(r) * dist / n, sy = Math.cos(r) * dist / n;
  let p = {...pos}, blocked = false, slid = false, obstacle = null;
  for (let i = 0; i < n; i++) {
    const s = stepWithSliding(p, sx, sy, obstacles);
    p = s.pos; blocked ||= s.blocked; slid ||= s.slid; obstacle = s.obstacle || obstacle;
    if (s.blocked) break;
  }
  return {pos: p, blocked, slid, obstacle};
}

/** Heading from a to b, degrees clockwise from north (for "go there"). */
export function bearing(a, b) {
  return ((Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI) + 360) % 360;
}

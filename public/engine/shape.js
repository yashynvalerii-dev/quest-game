// Arrival by an object's contour (owner 2026-11-28, Э2 step 1). One module for the engine (how far is the player
// from the object) and for drawing (the exact zone that counts: the object + the GPS margin), so what the scenario
// writer sees on the map is what the game counts.
// shape: {type: 'area', rings: [[[lat, lon], …], …]} — rings by the even-odd rule (holes, several outlines), or
//        {type: 'line', path: [[lat, lon], …]}.
// Pure; tested (tests/shape.test.mjs). Metres in a local flat projection — exact enough for objects up to a few km.

const R = 6371008.8;
const RAD = Math.PI / 180;

function projector(lat0, lon0) {
  const kx = Math.cos(lat0 * RAD) * R * RAD;
  const ky = R * RAD;
  return {
    to: ([lat, lon]) => [(lon - lon0) * kx, (lat - lat0) * ky],
    from: ([x, y]) => [lat0 + y / ky, lon0 + x / kx],
  };
}

const ringsOf = shape => (shape?.type === 'area' ? shape.rings : shape?.type === 'line' ? [shape.path] : []) || [];

export function isShape(shape) {
  const ok = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  if (shape?.type === 'area') return Array.isArray(shape.rings) && shape.rings.length > 0 && shape.rings.every(r => Array.isArray(r) && r.length >= 4 && r.every(ok));
  if (shape?.type === 'line') return Array.isArray(shape.path) && shape.path.length >= 2 && shape.path.every(ok);
  return false;
}

export const pointCount = shape => ringsOf(shape).reduce((s, r) => s + r.length, 0);

function segDist([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function insideRing([px, py], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Metres from the point {lat, lon} to the object: 0 inside an area, else to the nearest edge / the line. */
export function shapeDistanceM(shape, pt) {
  const rings = ringsOf(shape);
  if (!rings.length || !Number.isFinite(pt?.lat) || !Number.isFinite(pt?.lon)) return Infinity;
  const pr = projector(pt.lat, pt.lon);
  const p = [0, 0];
  const flat = rings.map(r => r.map(pr.to));
  if (shape.type === 'area' && flat.reduce((n, r) => n + (insideRing(p, r) ? 1 : 0), 0) % 2 === 1) return 0;
  let best = Infinity;
  for (const r of flat) for (let i = 1; i < r.length; i += 1) best = Math.min(best, segDist(p, r[i - 1], r[i]));
  return best;
}

/** A point that is surely in the zone (for tests and the lab's "at"): the centre if inside, else a vertex. */
export function pointIn(shape, centre) {
  if (centre && shapeDistanceM(shape, centre) === 0) return centre;
  const [lat, lon] = ringsOf(shape)[0][0];
  return {lat, lon};
}

const signedArea = r => r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2;
const oriented = (r, ccw) => ((signedArea(r) > 0) === ccw ? r : [...r].reverse());

/**
 * The zone as polygons to fill with the NON-ZERO rule (their union): the area itself (holes wound the other way),
 * a band of the margin along every edge and a disc at every vertex. → [[[lat, lon], …], …] (rings of one multipolygon,
 * already oriented).
 */
export function zonePieces(shape, marginM, steps = 16) {
  const rings = ringsOf(shape);
  if (!rings.length) return [];
  const pr = projector(rings[0][0][0], rings[0][0][1]);
  const flat = rings.map(r => r.map(pr.to));
  const out = [];
  if (shape.type === 'area') {
    flat.forEach((r, i) => {
      // depth = how many other outlines contain this one: odd → a hole
      const depth = flat.reduce((n, o, j) => n + (j !== i && insideRing(r[0], o) ? 1 : 0), 0);
      out.push(oriented(r, depth % 2 === 0));
    });
  }
  const d = Math.max(0, Number(marginM) || 0);
  if (d > 0) {
    for (const r of flat) {
      for (let i = 1; i < r.length; i += 1) {
        const [ax, ay] = r[i - 1];
        const [bx, by] = r[i];
        const len = Math.hypot(bx - ax, by - ay);
        if (!len) continue;
        const nx = (-(by - ay) / len) * d;
        const ny = ((bx - ax) / len) * d;
        out.push(oriented([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny], [ax + nx, ay + ny]], true));
      }
      for (const [x, y] of r) {
        const disc = [];
        const rr = d / Math.cos(Math.PI / steps); // drawn around the circle, so the drawing never shows less than counts
        for (let k = 0; k <= steps; k += 1) disc.push([x + rr * Math.cos((2 * Math.PI * k) / steps), y + rr * Math.sin((2 * Math.PI * k) / steps)]);
        out.push(disc); // counter-clockwise already
      }
    }
  }
  return out.map(r => r.map(p => pr.from(p).map(v => Math.round(v * 1e7) / 1e7)));
}

/** Fewer points for a long outline (Broker gives every vertex): keeps at most `max` points per ring, ends kept. */
export function simplify(shape, max = 400) {
  const cut = r => {
    if (r.length <= max) return r;
    const step = (r.length - 1) / (max - 1);
    return Array.from({length: max}, (_, i) => r[Math.round(i * step)]);
  };
  if (shape?.type === 'area') return {type: 'area', rings: shape.rings.map(cut)};
  if (shape?.type === 'line') return {type: 'line', path: cut(shape.path)};
  return shape;
}

/**
 * The outer border of the zone (where "on the spot" ends) as closed rings [[lat, lon], …], traced by marching squares
 * over the same distance the engine uses — the dashed line on every map. Grid step: ~1 % of the object, 1…8 m.
 */
export function zoneOutline(shape, marginM) {
  const rings = ringsOf(shape);
  if (!rings.length) return [];
  const d = Math.max(0, Number(marginM) || 0);
  const pr = projector(rings[0][0][0], rings[0][0][1]);
  const pts = rings.flat().map(pr.to);
  const xs = pts.map(p => p[0]);
  const ys = pts.map(p => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2 * d;
  const step = Math.min(8, Math.max(1, span / 150));
  const x0 = Math.min(...xs) - d - 2 * step;
  const y0 = Math.min(...ys) - d - 2 * step;
  const nx = Math.ceil((Math.max(...xs) + d + 2 * step - x0) / step) + 1;
  const ny = Math.ceil((Math.max(...ys) + d + 2 * step - y0) / step) + 1;
  const flat = rings.map(r => r.map(pr.to));
  const dist = (x, y) => {
    if (shape.type === 'area' && flat.reduce((n, r) => n + (insideRing([x, y], r) ? 1 : 0), 0) % 2 === 1) return -1;
    let best = Infinity;
    for (const r of flat) for (let i = 1; i < r.length; i += 1) best = Math.min(best, segDist([x, y], r[i - 1], r[i]));
    return best;
  };
  const v = [];
  for (let j = 0; j < ny; j += 1) { const row = []; for (let i = 0; i < nx; i += 1) row.push(dist(x0 + i * step, y0 + j * step) - d); v.push(row); }
  // Marching squares: segments where value crosses 0, interpolated on the cell edges.
  const segs = [];
  const lerp = (a, b, va, vb) => { const t = va / (va - vb); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  for (let j = 0; j < ny - 1; j += 1) {
    for (let i = 0; i < nx - 1; i += 1) {
      const c = [[x0 + i * step, y0 + j * step], [x0 + (i + 1) * step, y0 + j * step], [x0 + (i + 1) * step, y0 + (j + 1) * step], [x0 + i * step, y0 + (j + 1) * step]];
      const val = [v[j][i], v[j][i + 1], v[j + 1][i + 1], v[j + 1][i]];
      const cross = [];
      for (let k = 0; k < 4; k += 1) {
        const a = val[k];
        const b = val[(k + 1) % 4];
        if ((a <= 0) !== (b <= 0)) cross.push(lerp(c[k], c[(k + 1) % 4], a, b));
      }
      if (cross.length === 2) segs.push(cross);
      else if (cross.length === 4) { segs.push([cross[0], cross[1]]); segs.push([cross[2], cross[3]]); }
    }
  }
  // Join the segments into rings.
  const key = p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
  const ends = new Map();
  segs.forEach((s, n) => { for (const p of s) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(n); } });
  const used = new Set();
  const out = [];
  for (let n = 0; n < segs.length; n += 1) {
    if (used.has(n)) continue;
    used.add(n);
    const ring = [segs[n][0], segs[n][1]];
    for (;;) {
      const tail = ring.at(-1);
      const next = (ends.get(key(tail)) || []).find(m => !used.has(m));
      if (next === undefined) break;
      used.add(next);
      const s = segs[next];
      ring.push(key(s[0]) === key(tail) ? s[1] : s[0]);
    }
    if (ring.length > 3) out.push(ring.map(p => pr.from(p).map(x => Math.round(x * 1e7) / 1e7)));
  }
  return out;
}

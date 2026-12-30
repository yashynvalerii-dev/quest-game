// Texts on our map (owner 2026-11-28, Э2 step 2): the scenario's game names and labels — always, large, own colour;
// real names from Broker data — streets along the street and places from a middle zoom, house numbers from a close
// zoom; nothing overlaps, game texts win. One module for the constructor now and the player's map later (step 3).
// Pure: candidates from data, placement in screen pixels. Leaflet drawing — public/map/textlayer.js.
// Tested: tests/text.test.mjs.

/** From which zoom each kind shows. Game texts — always. */
export const TEXT_ZOOM = Object.freeze({game: 0, street: 16, place: 16, house: 18});

// Placement order: earlier wins a spot. Game labels, game names, then streets (orientation), places, house numbers.
const RANK = {label: 0, game: 1, street: 2, place: 3, house: 4};
const REPEAT_PX = {street: 320, place: 220}; // the same name again only this far away (streets, a row of tram stops)

const RAD = Math.PI / 180;

/** A point well inside an area (farthest from its edges on a grid) — the centre of an L-shaped building can be outside. */
export function insidePoint(rings) {
  const outer = rings[0];
  let s = 90, n = -90, w = 180, e = -180;
  for (const [lat, lon] of outer) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon); }
  const kx = Math.cos(((s + n) / 2) * RAD);
  const inside = (lat, lon) => {
    let c = false;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ya, xa] = r[i], [yb, xb] = r[j];
      if ((ya > lat) !== (yb > lat) && lon < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) c = !c;
    }
    return c;
  };
  const edgeDist = (lat, lon) => {
    let best = Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i++) {
      const ax = r[i - 1][1] * kx, ay = r[i - 1][0], bx = r[i][1] * kx, by = r[i][0], px = lon * kx, py = lat;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
    }
    return best;
  };
  const centre = [(s + n) / 2, (w + e) / 2];
  let best = inside(...centre) ? {p: centre, d: edgeDist(...centre)} : null;
  const N = 9;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const lat = s + ((n - s) * i) / N, lon = w + ((e - w) * j) / N;
    if (!inside(lat, lon)) continue;
    const d = edgeDist(lat, lon);
    if (!best || d > best.d * 1.15) best = {p: [lat, lon], d}; // the centre wins a near tie: it looks natural
  }
  return best ? best.p : centre;
}

const anchorOf = o => (o.shape === 'point' ? o.latlngs : o.shape === 'area'
  ? insidePoint(o.type === 'relation' ? o.latlngs : [o.latlngs]) : null);
const isStreetLike = o => o.shape === 'line' && (o.tags.highway || o.tags.waterway || o.tags.railway);

/**
 * Real names of the area's objects (Broker data): computed once per area.
 * → [{key, kind: 'street'|'place'|'house', text, at?: [lat, lon], path?: [[lat, lon]…], size}]
 */
export function realTexts(objects) {
  const out = [];
  for (const o of objects) {
    const name = o.tags?.name;
    if (name && isStreetLike(o)) out.push({key: o.key, kind: 'street', text: name, path: o.latlngs, size: o.lengthM || 0});
    else if (name && o.shape !== 'line') out.push({key: o.key, kind: 'place', text: name, at: anchorOf(o), size: o.sizeM2 || 0});
    const no = o.tags?.['addr:housenumber'];
    if (no && o.shape !== 'line' && !name) out.push({key: o.key, kind: 'house', text: no, at: anchorOf(o), size: 0});
  }
  // bigger places first: a park's name before a kiosk's
  return out.sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.size - a.size);
}

/**
 * The scenario's texts: quest.names (an object's name for the player — needs the object, byKey: key → object) and
 * quest.labels (free text at a spot). → [{key?, kind: 'game'|'label', text, at?, path?}]
 */
/**
 * D-093 (owner 2026-12-19; scenarist's letters 16.12 and 18.12): labels of one place — the same text once; different
 * texts — one label in lines (the category and the name, as a Google Maps / OSM pin), never stacked over each other.
 * «One place» = within SAME_M metres. The first label's icon stays.
 */
const SAME_M = 3;
export function mergeLabels(list) {
  const out = [], groups = [];
  for (const l of list) {
    if (l.kind !== 'label' || !Array.isArray(l.at)) { out.push(l); continue; }
    const k = 111320, near = g => Math.hypot((g.at[0] - l.at[0]) * k, (g.at[1] - l.at[1]) * k * Math.cos(l.at[0] * Math.PI / 180)) <= SAME_M;
    const g = groups.find(near);
    if (!g) { const ng = {...l, lines: [l.text]}; groups.push(ng); out.push(ng); continue; }
    const t = String(l.text);
    if (g.lines.includes(t) || g.lines.some(x => x.includes(t))) continue; // the same name, or a part of a longer one
    const longer = g.lines.findIndex(x => t.includes(x));
    if (longer >= 0) g.lines[longer] = t; else if (g.lines.length < 3) g.lines.push(t); // at most three lines
    g.icon ??= l.icon;
    g.text = g.lines.join('\n');
  }
  return out.map(({lines, ...l}) => l);
}

export function gameTexts(quest, byKey) {
  const out = [];
  for (const l of quest?.labels || []) out.push({kind: 'label', text: l.text, at: [l.lat, l.lon]});
  for (const n of quest?.names || []) {
    const o = byKey?.get(n.osm);
    if (!o) continue; // its area is not loaded (yet)
    if (o.shape === 'line') out.push({key: o.key, kind: 'game', text: n.name, path: o.latlngs});
    else out.push({key: o.key, kind: 'game', text: n.name, at: anchorOf(o)});
  }
  return out;
}

// --- placement -----------------------------------------------------------------------------------------------------

// A text box: centre (x, y), half sizes (hw, hh), angle a (radians). Overlap of two rotated boxes — separating axes.
function corners(b) {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.x + u * b.hw * c - v * b.hh * s, b.y + u * b.hw * s + v * b.hh * c]);
}
export function overlap(p, q) {
  if (Math.hypot(p.x - q.x, p.y - q.y) > Math.hypot(p.hw, p.hh) + Math.hypot(q.hw, q.hh)) return false;
  const pc = corners(p), qc = corners(q);
  for (const b of [p, q]) for (const a of [b.a, b.a + Math.PI / 2]) {
    const ax = Math.cos(a), ay = Math.sin(a);
    const proj = cs => cs.map(([x, y]) => x * ax + y * ay);
    const P = proj(pc), Q = proj(qc);
    if (Math.max(...P) < Math.min(...Q) || Math.max(...Q) < Math.min(...P)) return false;
  }
  return true;
}

/** Readable angle: text never upside down. */
const upright = a => (a > Math.PI / 2 ? a - Math.PI : a < -Math.PI / 2 ? a + Math.PI : a);

/**
 * Place texts for one view. cands — gameTexts then realTexts (any order: sorted here, stable).
 * view: {zoom, toPx([lat, lon]) → [x, y], width: (text, kind) → px, height: kind → px, w, h (viewport px),
 *        obstacles?: boxes the real names keep away from (task pins), real?: show real names (default true)}
 * → [{text, kind, x, y, angle}] in drawing order.
 */
export function placeTexts(cands, view) {
  const {zoom, toPx, width, height, w, h, obstacles = [], real = true} = view;
  const gameKeys = new Set(cands.filter(c => c.kind === 'game').map(c => c.key));
  const list = cands.map((c, i) => ({c, i}))
    .filter(({c}) => (c.kind === 'game' || c.kind === 'label' || (real && zoom >= TEXT_ZOOM[c.kind] && !gameKeys.has(c.key))))
    .sort((a, b) => RANK[a.c.kind] - RANK[b.c.kind] || a.i - b.i)
    .map(({c}) => c);
  const taken = [...obstacles];
  const placed = [];
  const seenText = new Map(); // kind + name → placed centres
  const margin = 40;
  const onScreen = b => b.x + b.hw > -margin && b.x - b.hw < w + margin && b.y + b.hh > -margin && b.y - b.hh < h + margin;
  // a real name is drawn whole or not at all (no "hannesplatz" cut by the map edge)
  const whole = b => corners(b).every(([x, y]) => x >= 0 && x <= w && y >= 0 && y <= h);

  for (const c of list) {
    const isGame = c.kind === 'game' || c.kind === 'label';
    const tw = width(c.text, c.kind, c.icon), th = height(c.kind) * (String(c.text).split('\n').length); // D-093: a two-line label
    const tries = [];
    if (c.path) {
      // along the line: the longest nearly straight on-screen stretch (several OSM segments in a row, the line
      // bending no more than a few px off the straight text) — game names take the longest one anyway
      const px = c.path.map(toPx);
      let best = null;
      for (let i = 0; i < px.length - 1; i++) {
        for (let j = i + 1; j < px.length && j - i <= 40; j++) {
          const [x1, y1] = px[i], [x2, y2] = px[j];
          const len = Math.hypot(x2 - x1, y2 - y1);
          if (!len) continue;
          let straight = true;
          for (let k = i + 1; k < j && straight; k++) {
            const d = Math.abs((x2 - x1) * (y1 - px[k][1]) - (x1 - px[k][0]) * (y2 - y1)) / len;
            straight = d <= Math.max(3, th * 0.35);
          }
          if (!straight) break;
          const mid = {x: (x1 + x2) / 2, y: (y1 + y2) / 2};
          if (mid.x < 0 || mid.x > w || mid.y < 0 || mid.y > h) continue;
          if (!best || len > best.len) best = {len, ...mid, a: upright(Math.atan2(y2 - y1, x2 - x1))};
        }
      }
      if (!best || (!isGame && best.len < tw + 8)) continue;
      tries.push({x: best.x, y: best.y, hw: tw / 2 + 2, hh: th / 2 + 1, a: best.a});
    } else {
      const [x, y] = toPx(c.at);
      const box = (dx, dy) => ({x: x + dx, y: y + dy, hw: tw / 2 + 2, hh: th / 2 + 1, a: 0});
      // centre, then just below / above / right / left of the spot (a task pin stands right on it)
      tries.push(box(0, 0), box(0, th + 4), box(0, -th - 4), box(tw / 2 + 10, 0), box(-tw / 2 - 10, 0));
    }
    if (!onScreen(tries[0])) continue;
    const tag = `${c.kind}\u0000${c.text}`;
    if (REPEAT_PX[c.kind] && (seenText.get(tag) || []).some(p => Math.hypot(p.x - tries[0].x, p.y - tries[0].y) < REPEAT_PX[c.kind])) continue;
    // Game texts never collide with real names (those come later) and keep clear of each other where they can.
    const free = b => (isGame || whole(b)) && !taken.some(t => (isGame ? t.game : true) && overlap(b, t));
    const spot = tries.find(free) || (isGame ? tries[0] : null);
    if (!spot) continue;
    taken.push({...spot, game: isGame});
    placed.push({text: c.text, kind: c.kind, x: spot.x, y: spot.y, angle: spot.a, ...(c.icon ? {icon: c.icon} : {})});
    seenText.set(tag, [...(seenText.get(tag) || []), spot]);
  }
  return placed;
}

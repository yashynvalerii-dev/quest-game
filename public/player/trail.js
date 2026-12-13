// D-063: the player's own trail on the map — the track logic carried over from Trip Group
// (yashynvalerii-dev/trip-group, public/js/geo.js trackSegments, owner's project): a tail by time, older parts fade,
// a gap (the screen was off) is drawn dashed, coarse fixes and impossible jumps are not drawn.
// Kept only on this phone (never sent anywhere); the scenarist may forbid it for a quest (quest.settings.trail === false).
import {distanceM} from '../engine/v2.js';

export const TRAIL_LIMIT = 5000; // points kept (≈ 7 h at one point per 5 s)
export const TRAIL_TAILS = Object.freeze([10, 30, 60, 0]); // minutes; 0 — the whole game
export const TRAIL_COLOURS = Object.freeze(['#7048e8', '#e8590c', '#1c7ed6', '#2f9e44', '#c2255c', '#14231c']);
export const TRAIL_STYLES = Object.freeze(['solid', 'dashed', 'dotted']);
export const TRAIL_DEFAULTS = Object.freeze({on: false, tail: 30, fade: true, colour: '#7048e8', width: 4, style: 'solid', maxAcc: 30});

/** Add a fix {lat, lon, accuracy, at}: a new point after 3 m of movement or 5 s; returns the (same or new) list. */
export function addPoint(points, fix) {
  if (!Number.isFinite(fix?.lat) || !Number.isFinite(fix?.lon) || !Number.isFinite(fix?.at)) return points;
  const last = points[points.length - 1];
  const p = {lat: fix.lat, lon: fix.lon, t: fix.at, acc: Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null};
  if (last && p.t - last.t < 5000 && distanceM(last, p) < 3) return points;
  const next = [...points, p];
  return next.length > TRAIL_LIMIT ? next.slice(next.length - TRAIL_LIMIT) : next;
}

/**
 * Split the trail into drawable segments {a, b, gap, opacity} (Trip Group's trackSegments): points older than the
 * tail are dropped, coarse ones (accuracy worse than maxAcc) skipped, a jump faster than maxSpeed m/s not joined.
 */
export function trailSegments(points, now, {tailMs = 30 * 60000, gapMs = 60000, minOpacity = 0.15, maxSpeed = 70, maxAcc = 30, fade = true} = {}) {
  const pts = points.filter(p => (!tailMs || now - p.t <= tailMs) && !(p.acc > maxAcc)).sort((x, y) => x.t - y.t);
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (distanceM(a, b) / Math.max(1, (b.t - a.t) / 1000) > maxSpeed) continue;
    const opacity = fade && tailMs ? Math.max(minOpacity, 1 - (now - b.t) / tailMs) : 1;
    segs.push({a, b, gap: b.t - a.t > gapMs, opacity: Math.round(opacity * 100) / 100});
  }
  return segs;
}

/** The trail settings of the phone, checked (anything unknown falls back to the defaults). */
export function cleanTrail(s) {
  const o = s && typeof s === 'object' ? s : {};
  return {
    on: typeof o.on === 'boolean' ? o.on : TRAIL_DEFAULTS.on,
    tail: TRAIL_TAILS.includes(o.tail) ? o.tail : TRAIL_DEFAULTS.tail,
    fade: typeof o.fade === 'boolean' ? o.fade : TRAIL_DEFAULTS.fade,
    colour: TRAIL_COLOURS.includes(o.colour) ? o.colour : TRAIL_DEFAULTS.colour,
    width: [2, 4, 6].includes(o.width) ? o.width : TRAIL_DEFAULTS.width,
    style: TRAIL_STYLES.includes(o.style) ? o.style : TRAIL_DEFAULTS.style,
    maxAcc: [15, 30, 50].includes(o.maxAcc) ? o.maxAcc : TRAIL_DEFAULTS.maxAcc,
  };
}

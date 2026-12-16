// Developer mode (owner 2026-12-16): the organizer walks a virtual figure on the phone to run a story at home, in the
// real player screens. The controls are STALKER GPS's test world (ADR-035, ADR-043…045, approved by the owner on the
// phone): no compass, turn buttons ⟳ / ⟲ by 15°, walk / stop, speed by turns ×0.5 → ×1 → ×1.5 → ×2 → ×5, «go here» on
// the map. The movement is the lab's walker (engine/walker.js), without obstacles here (no area pack in the game).
// Pure logic (tests/dev-walk.test.mjs); play.js feeds its fixes to the engine instead of the GPS ones.
import {WALK, toLocal, toLatLon, walk, bearing} from '../engine/walker.js';
// Long press on the map = teleport there, as in the lab (owner 2026-12-16: the figure appeared at home, 1593 km away).

export const DEV = Object.freeze({accuracyM: 4, arriveM: 2, farM: 1000, key: code => `qg.dev.${code}`});

/** The middle of the game area: the mean of the zone and character centres (where the figure appears by default). */
export function gameCentre(quest) {
  const pts = [...(quest?.zones || []), ...(quest?.characters || [])].map(o => o.place).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
  if (!pts.length) return null;
  return {lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length};
}
/** Where the figure starts: the real position when it is in the game area (≤ farM from its middle), else the middle. */
export function devStartAt(quest, fix) {
  const c = gameCentre(quest);
  if (!c) return fix ? {lat: fix.lat, lon: fix.lon} : null;
  if (!fix) return c;
  const d = Math.hypot((fix.lat - c.lat) * 111195, (fix.lon - c.lon) * 111195 * Math.cos(c.lat * Math.PI / 180));
  return d <= DEV.farM ? {lat: fix.lat, lon: fix.lon} : c;
}

/** A virtual figure at `start` ({lat, lon}); `saved` — {pos, heading, mult} from a previous session of this game. */
export function createDevWalker(start, saved = null) {
  const origin = {lat: start.lat, lon: start.lon};
  let pos = saved?.pos && Number.isFinite(saved.pos.lat) ? {lat: saved.pos.lat, lon: saved.pos.lon} : {...origin};
  let heading = Number.isFinite(saved?.heading) ? saved.heading : 0;
  let mult = WALK.multipliers.includes(saved?.mult) ? saved.mult : 1;
  let walking = false, target = null;
  const norm = d => ((d % 360) + 360) % 360;
  return {
    /** Moves the figure for dtS seconds; returns a fix for the engine. */
    step(dtS, at = Date.now()) {
      if (target) {
        const here = toLocal(origin, pos), there = toLocal(origin, target);
        const left = Math.hypot(there.x - here.x, there.y - here.y);
        if (left <= DEV.arriveM) { pos = {...target}; target = null; walking = false; }
        else {
          heading = bearing(here, there);
          const speed = (WALK.speedKmh * mult) / 3.6;
          const r = walk(here, heading, Math.min(speed, left / Math.max(dtS, 1e-3)), dtS, []);
          pos = toLatLon(origin, r.pos);
        }
      } else if (walking) {
        pos = toLatLon(origin, walk(toLocal(origin, pos), heading, (WALK.speedKmh * mult) / 3.6, dtS, []).pos);
      }
      return {lat: pos.lat, lon: pos.lon, accuracy: DEV.accuracyM, at, dev: true};
    },
    turn(deg) { heading = norm(heading + deg); target = null; },
    toggle() { walking = !walking; if (!walking) target = null; return walking; },
    stop() { walking = false; target = null; },
    cycleSpeed() { mult = WALK.multipliers[(WALK.multipliers.indexOf(mult) + 1) % WALK.multipliers.length]; return mult; },
    goTo(p) { target = {lat: p.lat, lon: p.lon}; walking = true; },
    moveTo(p) { pos = {lat: p.lat, lon: p.lon}; target = null; walking = false; },
    state: () => ({pos: {...pos}, heading, mult, walking, target: target ? {...target} : null}),
    saved: () => ({pos: {...pos}, heading, mult}),
  };
}

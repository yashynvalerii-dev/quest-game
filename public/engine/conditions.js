// Conditions of format v2 (`when` on edges and hints). Pure; unknown conditions are false and reported by the
// validator, never thrown at the player.
import {durationMs, distanceM} from './v2.js';
import {isLogic, truthy} from './logic.js';

const OPS = {'>=': (a, b) => a >= b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '<': (a, b) => a < b, '=': (a, b) => a === b, '!=': (a, b) => a !== b};
export const CONDITION_KEYS = Object.freeze(['all', 'any', 'not', 'check', 'answer', 'flag', 'counter', 'time', 'idle', 'near', 'review', 'teamSize', 'script']);

function compare(cond, value) {
  for (const [op, fn] of Object.entries(OPS)) if (op in cond) return fn(value, cond[op]);
  return false;
}

/** Minutes since local midnight and weekday 1..7 (Mon..Sun) of a game time, in the given time zone. */
export function localClock(at, timeZone = 'Europe/Berlin') {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone, hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23'})
    .formatToParts(new Date(at));
  const get = type => parts.find(p => p.type === type)?.value;
  const day = {Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7}[get('weekday')];
  return {minutes: Number(get('hour')) * 60 + Number(get('minute')), day};
}
const hhmm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/**
 * ctx: {vars, result: {checks: {kind: 'ok'|'wrong'}, answer: 'right'|'wrong'|null, review}, now, since (game time the
 * current node opened or last progressed), pos: {lat, lon}|null, place, timeZone, scripts: {id: fn}}
 */
export function evaluate(cond, ctx) {
  if (cond === undefined || cond === null) return true;
  if (typeof cond !== 'object' || Array.isArray(cond)) return false;
  if ('all' in cond) return Array.isArray(cond.all) && cond.all.every(c => evaluate(c, ctx));
  if ('any' in cond) return Array.isArray(cond.any) && cond.any.some(c => evaluate(c, ctx));
  if ('not' in cond) return !evaluate(cond.not, ctx);
  if ('check' in cond) return (ctx.result?.checks?.[cond.check] ?? null) === (cond.is ?? 'ok');
  if ('answer' in cond) return (ctx.result?.answer ?? null) === cond.answer;
  if ('review' in cond) return (ctx.result?.review ?? null) === cond.review;
  if ('flag' in cond) return 'is' in cond ? ctx.vars?.[cond.flag] === cond.is : Boolean(ctx.vars?.[cond.flag]);
  if ('counter' in cond) return compare(cond, Number(ctx.vars?.[cond.counter] ?? 0));
  if ('time' in cond) {
    const {minutes, day} = localClock(ctx.now, ctx.timeZone);
    const t = cond.time || {};
    if (Array.isArray(t.days) && !t.days.includes(day)) return false;
    const from = hhmm(t.from), to = hhmm(t.to);
    if (from !== null && minutes < from) return false;
    if (to !== null && minutes >= to) return false;
    return true;
  }
  if ('idle' in cond) {
    const ms = durationMs(cond.idle);
    return ms !== null && Number.isFinite(ctx.since) && ctx.now - ctx.since >= ms;
  }
  if ('near' in cond) {
    const p = ctx.place;
    return Boolean(ctx.pos && p && Number.isFinite(p.lat)) && distanceM(ctx.pos, p) <= Number(cond.near);
  }
  if ('teamSize' in cond) return compare(cond.teamSize || {}, Number(ctx.teamSize ?? 1));
  // K1: anything else that is a JsonLogic formula — {"<": [{"var": "weight"}, 10]}
  if (!CONDITION_KEYS.some(k => k in cond) && isLogic(cond)) return truthy(cond, ctx.vars);
  if ('script' in cond) {
    const fn = ctx.scripts?.[cond.script];
    try { return typeof fn === 'function' ? Boolean(fn(ctx)) : false; } catch { return false; }
  }
  return false;
}

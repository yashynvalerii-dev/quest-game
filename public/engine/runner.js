// Lab test runs (docs/LAB_RUN_FORMAT.md): a file says what virtual players do and what we expect; this runner plays
// it on the REAL engine without a screen and returns PASS/FAIL per expectation. Pure; no coordinates in the file —
// "at" puts the player in the middle of a task's zone.
import {newGame, apply} from './game.js';
import {nodeOf} from './v2.js';
import {pointIn} from './shape.js';
import {byContour} from './arrival.js';

export const RUN_FORMAT = 'quest-game/lab-run';
const ACTIONS = ['start', 'at', 'away', 'confirm', 'submit', 'hint', 'choose', 'give', 'wait'];
const EXPECT_KEYS = ['open', 'closed', 'done', 'finished', 'points', 'vars', 'refused'];

/** Shape check of a run file → list of problems (empty = fine). */
export function checkRunFile(run) {
  const out = [];
  if (!run || typeof run !== 'object' || Array.isArray(run)) return ['not-object'];
  if (run.format !== RUN_FORMAT || run.version !== 1) out.push('format');
  if (!Array.isArray(run.steps) || !run.steps.length) out.push('steps');
  const players = new Set(Array.isArray(run.players) && run.players.length ? run.players : ['p1']);
  (run.steps || []).forEach((s, i) => {
    if (!s || typeof s !== 'object') { out.push(`step ${i + 1}: bad`); return; }
    if (s.do !== undefined && !ACTIONS.includes(s.do)) out.push(`step ${i + 1}: unknown do "${s.do}"`);
    if (s.do === undefined && s.expect === undefined) out.push(`step ${i + 1}: neither do nor expect`);
    if (s.do !== 'wait' && !players.has(s.player ?? 'p1')) out.push(`step ${i + 1}: unknown player "${s.player}"`);
    for (const k of Object.keys(s.expect || {})) if (!EXPECT_KEYS.includes(k)) out.push(`step ${i + 1}: unknown expect "${k}"`);
  });
  return out;
}

const away = place => ({lat: place.lat + 0.01, lon: place.lon}); // about a kilometre north

/**
 * run(quest, file, {startAt}) → {ok, passed, failed, results: [{n, player, what, pass, detail}], states}
 * Steps are 1 s of game time apart; "wait" moves game time forward.
 */
export function runLab(quest, file, {startAt = Date.UTC(2026, 0, 3, 10, 0)} = {}) {
  const problems = checkRunFile(file);
  if (problems.length) return {ok: false, passed: 0, failed: 1, results: [{n: 0, what: 'file', pass: false, detail: problems.join('; ')}], states: {}};
  const ids = Array.isArray(file.players) && file.players.length ? file.players : ['p1'];
  const states = Object.fromEntries(ids.map(id => [id, newGame(quest, id)]));
  const last = {};
  const results = [];
  let t = startAt;
  const step = (id, ev) => {
    const r = apply(quest, states[id], {...ev, at: t});
    states[id] = r.state;
    last[id] = r.notes;
    return r.notes;
  };
  const tickAll = () => { for (const id of ids) if (states[id].startedAt) step(id, {type: 'tick'}); };

  file.steps.forEach((s, i) => {
    const n = i + 1;
    const id = s.player ?? ids[0];
    t += 1000;
    if (s.do) {
      const what = `${s.do}${s.node ? ` ${s.node}` : ''}${s.option ? ` → ${s.option}` : ''}`;
      if (s.do === 'wait') {
        const minutes = Number(s.minutes) || 0;
        for (let m = 0; m < minutes; m += 1) { t += 60000; tickAll(); }
        results.push({n, player: null, what: `wait ${minutes} min`, pass: true});
        return;
      }
      if (s.do === 'at' || s.do === 'away') {
        const place = nodeOf(quest, s.node)?.place;
        if (!Number.isFinite(place?.lat)) { results.push({n, player: id, what, pass: false, detail: 'no-place'}); return; }
        // "at" an object's contour: a point surely inside it (the average of an L-shaped building may lie outside).
        const here = byContour(place) ? pointIn(place.shape, place) : place;
        const p = s.do === 'at' ? here : away(place);
        let notes = [];
        for (let k = 0; k < 3; k += 1) { notes = notes.concat(step(id, {type: 'gps', lat: p.lat, lon: p.lon, accuracy: 3})); t += 1000; }
        last[id] = notes;
        results.push({n, player: id, what, pass: true});
        return;
      }
      const ev = s.do === 'start' ? {type: 'start'}
        : s.do === 'confirm' ? {type: 'confirm', node: s.node}
        : s.do === 'submit' ? {type: 'submit', node: s.node, kind: s.kind, value: s.value}
        : s.do === 'hint' ? {type: 'hint', node: s.node, index: states[id].active[s.node]?.hints?.length ?? 0}
        : s.do === 'choose' ? {type: 'choose', node: s.node, option: s.option}
        : {type: 'organizer', action: 'give', node: s.node};
      const notes = step(id, ev);
      const refused = notes.find(x => x.type === 'refused');
      // An action that was refused is a result in itself; the file says with "expect.refused" when that is wanted.
      results.push({n, player: id, what, pass: !refused || Boolean(s.expect?.refused), detail: refused ? `refused: ${refused.reason}` : undefined});
    }
    if (s.expect) {
      const st = states[id];
      const fails = [];
      const e = s.expect;
      for (const x of e.open || []) if (!st.active[x]) fails.push(`not open: ${x}`);
      for (const x of e.closed || []) if (st.active[x]) fails.push(`still open: ${x}`);
      for (const x of e.done || []) if (!st.done[x]) fails.push(`not done: ${x}`);
      if ('finished' in e && (st.finished?.node ?? null) !== e.finished) fails.push(`finished: ${st.finished?.node ?? 'no'} (want ${e.finished ?? 'no'})`);
      if ('points' in e && st.points !== e.points) fails.push(`points: ${st.points} (want ${e.points})`);
      for (const [k, v] of Object.entries(e.vars || {})) if (st.vars[k] !== v) fails.push(`${k}: ${JSON.stringify(st.vars[k])} (want ${JSON.stringify(v)})`);
      if ('refused' in e) {
        const r = (last[id] || []).find(x => x.type === 'refused');
        if ((r?.reason ?? null) !== e.refused) fails.push(`refused: ${r?.reason ?? 'no'} (want ${e.refused})`);
      }
      results.push({n, player: id, what: 'expect', pass: !fails.length, detail: fails.join('; ') || undefined});
    }
  });
  const failed = results.filter(r => !r.pass).length;
  return {ok: failed === 0, passed: results.length - failed, failed, results, states};
}

// The robot player (owner «да» 2026-11-29: «Играть» = build + robot + logic check → report). It plays the quest on the
// real engine along every branch: comes to the places, answers right and wrong, tries every option of a choice,
// waits when the game waits. It collects script errors during play, stuck games, steps and finishes nobody reaches,
// endless paths. Pure and deterministic; tests: tests/robot.test.mjs.
import {newGame, apply, viewOf, itemNear, itemIds} from './game.js';
import {nodeOf} from './v2.js';
import {upgraded} from '../quest/format.js';
import {pointIn} from './shape.js';
import {byContour} from './arrival.js';

export const ROBOT_LIMITS = Object.freeze({states: 600, depth: 80, waits: 30});
const T0 = Date.UTC(2026, 0, 3, 10, 0); // a Saturday morning in Erfurt
const WRONG = 'робот-неверно';

const checksOf = node => (Array.isArray(node?.checks?.list) ? node.checks.list : Array.isArray(node?.checks) ? node.checks : []);

/** Moves the robot can make now: [{label, events: [ev…]}]. Every move is tried on its own copy of the game. */
function movesOf(quest, st) {
  const view = viewOf(quest, st);
  const moves = [];
  const ids = new Set([...view.items.map(i => i.id), ...Object.keys(st.active)]); // active steps the screen does not list
  for (const id of ids) {
    const node = nodeOf(quest, id);
    if (!node) continue;
    if (node.type === 'choice') {
      for (const o of st.active[id]?.left || node.options || []) moves.push({label: `выбор ${id} → ${o}`, events: [{type: 'choose', node: id, option: o}]});
      continue;
    }
    if (node.type !== 'task') continue;
    const checks = checksOf(node);
    const here = Number.isFinite(node.place?.lat) ? (byContour(node.place) ? pointIn(node.place.shape, node.place) : node.place) : null;
    const at = here ? [1, 2, 3, 4].map(() => ({type: 'gps', lat: here.lat, lon: here.lon, accuracy: 3})) : [];
    const right = [];
    // «По сценарию» is completed by the scenario (completeTask), never by the player — the robot gets there through the
    // world's moves (commands, items, zones), not by a submit (QA 2026-12-09: false «no-such-check»)
    for (const c of checks) {
      if (c.kind === 'gps') right.push({type: 'confirm', node: id});
      else if (c.kind !== 'script') right.push({type: 'submit', node: id, kind: c.kind, value: c.kind === 'answer' ? (c.values || [])[0] ?? '' : c.value ?? ''});
    }
    if (at.length || right.length) moves.push({label: `задание ${id}: верно`, events: [...at, ...right]});
    const asked = checks.filter(c => c.kind !== 'gps' && c.kind !== 'script');
    // wrong answers: until the attempts run out (then the «wrong» exit), or once when attempts are unlimited
    const maxWrong = Math.max(1, ...asked.map(c => Number(c.attempts) || 0));
    if (asked.length && (st.active[id]?.attempts ?? 0) < maxWrong) moves.push({label: `задание ${id}: неверно`, events: [...at, ...asked.map(c => ({type: 'submit', node: id, kind: c.kind, value: WRONG}))]});
  }
  // «сообщение на экране»: close the first one (as the player does)
  // an open talk: each answer, or leave it
  if (view.talk) {
    view.talk.choices.forEach((c, i) => moves.push({label: `разговор ${view.talk.char} → ${c}`, events: [{type: 'talk-choice', option: i}]}));
    moves.push({label: `закончить разговор ${view.talk.char}`, events: [{type: 'talk-close'}]});
  }
  // a mini-game: the robot solves it or gives up (both ends of the scenario are tried)
  if (view.mini) for (const result of ['solved', 'gaveup']) moves.push({label: `мини-игра ${view.mini.name}: ${result === 'solved' ? 'решена' : 'сдался'}`, events: [{type: 'minigame-end', name: view.mini.name, result}]});
  if (view.popups?.length) moves.push({label: `закрыть сообщение ${view.popups[0].name}`, events: [{type: 'close-popup', name: view.popups[0].name}]});
  // «вопрос игроку с вариантами»: every button
  for (const q of view.asks || []) q.options.forEach((o, i) => moves.push({label: `вопрос ${q.id} → ${o}`, events: [{type: 'answer', ask: q.id, option: i}]}));
  // K3 zones: walk in, walk out (far away); timers: wait until the next one rings
  for (const z of quest.zones || []) {
    const inside = st.zones?.[z.id]?.inside;
    const p = byContour(z.place) ? pointIn(z.place.shape, z.place) : z.place;
    const to = inside ? {lat: p.lat + 0.05, lon: p.lon} : p;
    moves.push({label: `${inside ? 'выйти из зоны' : 'войти в зону'} ${z.id}`, events: [1, 2, 3, 4].map(() => ({type: 'gps', lat: to.lat, lon: to.lon, accuracy: 3}))});
  }
  // K4: walk to characters on the map and to things lying at steps; press every button (with every target)
  const go = (label, p) => moves.push({label, events: [1, 2, 3, 4].map(() => ({type: 'gps', lat: p.lat, lon: p.lon, accuracy: 3}))});
  for (const c of view.chars || []) if (!c.near && Number.isFinite(c.place?.lat)) go(`подойти к ${c.id}`, byContour(c.place) ? pointIn(c.place.shape, c.place) : c.place);
  for (const it of view.onMap || []) go(`подойти к предмету ${it.id}`, byContour(it.place) ? pointIn(it.place.shape, it.place) : it.place);
  // D-079: take a thing in hand (a scenario may need it in hand), put it away
  for (const it of view.bag || []) if (it.wear === 'hand' && !it.inHand) moves.push({label: `взять в руку ${it.id}`, events: [{type: 'hand', item: it.id}]});
  if (view.hand) moves.push({label: `убрать из руки ${view.hand.id}`, events: [{type: 'hand', item: null}]});
  for (const o of [...(view.near || []), ...(view.bag || [])]) {
    for (const c of (o.commands || []).filter(x => !('off' in x))) {
      if (!c.with) moves.push({label: `${o.id}: ${c.id}`, events: [{type: 'command', obj: o.id, command: c.id}]});
      else for (const x of c.targets) moves.push({label: `${o.id}: ${c.id} → ${x.id}`, events: [{type: 'command', obj: o.id, command: c.id, with: x.id}]});
    }
  }
  const next = Object.entries(st.timers || {}).sort(([, a], [, b]) => a - b)[0];
  if (next) moves.push({label: `ждать таймер ${next[0]}`, events: [{type: 'tick', until: next[1]}]});
  if (!moves.length && Object.keys(st.waiting).length) moves.push({label: 'ждать 10 мин', events: Array.from({length: 10}, () => ({type: 'tick', minutes: 1}))});
  return moves;
}

// What makes two games the same for the robot (not the clock): open steps with their progress, done, waiting, memory.
const sig = (quest, st) => JSON.stringify([
  Object.keys(st.active).sort().map(id => { const a = st.active[id]; return [id, a.attempts ?? 0, a.checks ?? null, a.answer ?? null, a.count ?? null, a.left ?? null]; }),
  Object.keys(st.done).sort(), Object.keys(st.waiting).sort(), st.vars, st.finished?.node ?? null, st.ended ? 1 : 0, st.closed,
  Object.entries(st.asks || {}).map(([k, q]) => [k, q.options, q.values ?? null]).sort(), st.items ?? null, st.talk ?? null, st.mem ?? null, // not st.talks: Ink's visit counts grow with every loop of a menu — endless «new» states
  Object.keys(st.zones || {}).filter(k => st.zones[k].inside).sort(), Object.entries(st.zones || {}).filter(([, z]) => z.off || z.shown !== undefined).map(([k, z]) => [k, Boolean(z.off), z.shown ?? null]).sort(), Object.keys(st.timers || {}).sort(),
  Object.entries(st.chars || {}).map(([k, c]) => [k, c.inside, c.shown ?? null, c.place ? [c.place.lat, c.place.lon] : null]).sort(), st.cmds ?? null,
  itemIds(quest, st).filter(id => itemNear(quest, st, id)), (st.popups || []).map(m => m.name),
  Object.entries(st.acts || {}).map(([k, a]) => [k, a.state]).sort()]);

/**
 * explore(quest) → {paths, finishes: {reached: [id], never: [id]}, steps: {opened: [id], never: [id]},
 *   stuck: [{path}], scriptErrors: [{message, reason, path}], refused: [{reason, node, path}], limit: bool, states}
 */
export function explore(quest, {limits = ROBOT_LIMITS, onProgress = null} = {}) {
  quest = upgraded(quest);
  const opened = new Set();
  const finished = new Set();
  const started = new Set();
  const stuck = [], scriptErrors = [], refused = [];
  const seen = new Set();
  let states = 0, limit = false, waitCapped = 0;
  const keyErr = new Set();

  const record = (notes, path) => {
    for (const n of notes) {
      if ((n.type === 'opened' || n.type === 'completed' || n.type === 'message') && n.node) opened.add(n.node);
      if (n.type === 'finished') finished.add(n.node);
      if (n.type === 'activity-started') started.add(n.node);
      if (n.type === 'script-error') {
        const k = `${n.reason}|${n.message}`;
        if (!keyErr.has(k)) { keyErr.add(k); scriptErrors.push({reason: n.reason, message: n.message, path: [...path]}); }
      }
      if (n.type === 'refused' && !['not-inside', 'finished', 'started'].includes(n.reason)) {
        refused.push({reason: n.reason, node: n.node ?? null, path: [...path]});
      }
    }
  };

  const start = apply(quest, newGame(quest, 'robot'), {type: 'start', at: T0});
  record(start.notes, ['старт']);
  const stack = [{st: start.state, path: ['старт'], t: T0, waits: 0}];
  while (stack.length) {
    const {st, path, t, waits} = stack.pop();
    if (st.ended) continue; // Free Play: a finish ends a chain, not the world — the robot looks further
    const key = sig(quest, st);
    if (seen.has(key)) continue;
    seen.add(key);
    if (++states > limits.states) { limit = true; break; }
    if (onProgress && states % 10 === 0) onProgress(states);
    if (path.length > limits.depth) { limit = true; continue; }
    const moves = movesOf(quest, st);
    // stuck = an activity is still going, or a task / a wait is open, and nothing can be done;
    // ended activities and a quiet world are not stuck (Free Play)
    if (!moves.length) {
      if (Object.values(st.acts || {}).some(a => a.state === 'running') || Object.keys(st.active).length || Object.keys(st.waiting).length) stuck.push({path});
      continue;
    }
    for (const m of moves.reverse()) {
      // a repeating timer (an anomaly's damage) is not a stuck game: stop waiting there, try the other moves
      // (scenario department 2026-12-02); a game with nothing else to do is still reported below
      if (m.label.startsWith('ждать') && waits >= limits.waits) { waitCapped++; if (moves.length === 1) stuck.push({path: [...path, 'ждёт без конца']}); continue; }
      let s = st, time = t;
      const notes = [];
      for (const ev of m.events) {
        // «need: any» — the task may be done after its first check: the rest of the move is not sent to a closed task
        if ((ev.type === 'confirm' || ev.type === 'submit') && !s.active[ev.node]) continue;
        time = Number.isFinite(ev.until) ? Math.max(time + 1000, ev.until) : time + (ev.type === 'tick' ? 60000 : 1000);
        const {until, ...plain} = ev;
        const r = apply(quest, s, {...plain, at: time});
        s = r.state; notes.push(...r.notes);
      }
      const p = [...path, m.label];
      record(notes, p);
      stack.push({st: s, path: p, t: time, waits: waits + (m.label.startsWith('ждать') ? 1 : 0)});
    }
  }
  const all = quest.nodes || [];
  const finishes = all.filter(n => n.type === 'finish').map(n => n.id);
  const steps = all.filter(n => n.type !== 'finish').map(n => n.id);
  return {
    finishes: {reached: finishes.filter(f => finished.has(f)), never: finishes.filter(f => !finished.has(f))},
    activities: {started: (quest.activities || []).map(a => a.id).filter(id => started.has(id)),
      never: (quest.activities || []).map(a => a.id).filter(id => !started.has(id))},
    steps: {opened: steps.filter(s => opened.has(s)), never: steps.filter(s => !opened.has(s))},
    stuck: stuck.slice(0, 10), scriptErrors: scriptErrors.slice(0, 20), refused: refused.slice(0, 20), limit, states, waitCapped,
  };
}

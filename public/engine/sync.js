// Offline-first plumbing (owner 2026-11-19: no network must never break the game; background sync when it is back).
// Pure helpers: an outbox of events with stable ids (sent again after a failure, never counted twice) and the game
// clock that does not trust the phone's wall clock.

/** Adds an event to the outbox with a stable id `${player}:${n}`. */
export function enqueue(outbox, player, event) {
  const n = (outbox.last ?? 0) + 1;
  return {last: n, items: [...(outbox.items || []), {id: `${player}:${n}`, ...event}]};
}

/**
 * Sends what is waiting. send(items) resolves to the ids the other side has stored (it keeps ids it already has,
 * so a resend after a lost answer does no harm). Returns the outbox without the acknowledged items.
 */
export async function flush(outbox, send) {
  const items = outbox.items || [];
  if (!items.length) return outbox;
  const acked = new Set(await send(items));
  return {...outbox, items: items.filter(e => !acked.has(e.id))};
}

/** The receiving side: stores each event once, answers with all ids it holds of the batch. */
export function receive(store, items) {
  const have = new Set(store.map(e => e.id));
  const fresh = items.filter(e => !have.has(e.id));
  return {store: [...store, ...fresh], acked: items.map(e => e.id)};
}

/**
 * Game clock (owner 2026-11-19): a monotonic stopwatch (performance.now — not changed by setting the phone's time)
 * plus an offset learned from the server when online; the offset is kept on the phone for reloads.
 * `speed` (lab only) accelerates game time. wall() is only used to detect a changed phone clock.
 */
export function createClock({mono = () => performance.now(), wall = () => Date.now(), offset = null, speed = 1} = {}) {
  let base = offset ?? wall() - mono();   // game time = base + mono(); first guess: the phone's clock
  let trusted = offset !== null;
  let anchorMono = mono(), anchorGame = base + anchorMono, rate = speed;
  const now = () => anchorGame + (mono() - anchorMono) * rate;
  return {
    now,
    get trusted() { return trusted; },
    get speed() { return rate; },
    /** Server time arrived (ms since epoch, measured at the middle of the request). */
    syncServer(serverMs) {
      anchorMono = mono(); anchorGame = serverMs; trusted = true;
      base = serverMs - anchorMono;
    },
    setSpeed(next) { anchorGame = now(); anchorMono = mono(); rate = Math.max(0, Number(next) || 0); },
    /** Lab: jump forward. */
    skip(ms) { anchorGame += ms; },
    /** Minutes between game time and the phone's clock: > 1 means somebody moved the phone's time (or no sync yet). */
    driftMin() { return Math.abs(now() - wall()) / 60000; },
    offset() { return base; },
  };
}

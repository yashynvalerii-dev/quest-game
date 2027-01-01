// «A new version switches on only outside the game» (owner 2026-11-28, Э2 step 4). While a game runs, the page
// tells the service worker so (a mark with an end time, renewed every minute — a crashed tab cannot block updates
// for longer than a few minutes); the worker then serves the app from its cache, so a reload in the middle of a game
// keeps the version the game started with, and a newly downloaded version waits. When the game ends the waiting
// version is switched on; it is used from the next opening of the page.
export const GAME_MARK_MS = 3 * 60 * 1000;
export const HEARTBEAT_MS = 60 * 1000;

/** Pure: is the game mark still valid? (also inlined in service-worker.js — keep them equal) */
export const markActive = (mark, now) => Boolean(mark && Number(mark.until) > now);

export function createUpdateGuard({sw = globalThis.navigator?.serviceWorker, now = () => Date.now()} = {}) {
  let inGame = false;
  let sent = 0;
  const post = msg => { try { sw?.controller?.postMessage(msg); } catch {} };
  async function release() {
    try { (await sw?.getRegistration?.())?.waiting?.postMessage({type: 'qg-skip-waiting'}); } catch {}
  }
  return {
    /** Call often (every tick is fine): sends only on a change or once a minute. */
    set(on) {
      const t = now();
      if (on && (!inGame || t - sent >= HEARTBEAT_MS)) { post({type: 'qg-game', until: t + GAME_MARK_MS}); sent = t; }
      if (!on && inGame) { post({type: 'qg-game', until: 0}); release(); }
      inGame = Boolean(on);
    },
    get inGame() { return inGame; },
  };
}

// --- Self-update (owner 2026-12-14, after field test 2: a phone kept an open tab on an old build for hours).
// Taken from Radar Fox b0038 (public/app.js: update check on resume and every hour, installed outside a game, reload
// on controllerchange) and the game-industry rule «download in the background, apply at a safe point»: outside a
// game the page reloads by itself (the editor saves first); in a street game or the lab a bar offers the update and it
// is applied at a safe point (the player's tap, «Начать заново») — the game is saved and continues after the reload.
export const UPDATE_CHECK = Object.freeze({intervalMs: 60 * 60 * 1000, resumeGapMs: 10 * 60 * 1000});
let pending = false, reloading = false;
/** Is a new version downloaded and waiting to be applied? */
export const updatePending = () => pending;

/**
 * Owner 2027-01-01: the page reloaded by itself while he was in the catalog dialog. A reload outside a game is quiet only
 * before the person has touched the page (a fresh open, the new version came in its first seconds) and with no dialog
 * open; otherwise the bar «Доступна новая версия» waits for his tap — the game-industry «apply at a safe point».
 */
export const QUIET_RELOAD_MS = 15000;
export function quietReload({loadedAt, now, touched, dialogOpen}) {
  return !touched && !dialogOpen && now - loadedAt <= QUIET_RELOAD_MS;
}

/** Applies the downloaded version: switches the waiting worker on and reloads (once). */
export async function applyUpdate({sw = globalThis.navigator?.serviceWorker, reload = () => globalThis.location.reload()} = {}) {
  if (reloading) return;
  reloading = true;
  try {
    const waiting = (await sw?.getRegistration?.())?.waiting;
    if (waiting) { sw.addEventListener('controllerchange', () => reload(), {once: true}); waiting.postMessage({type: 'qg-skip-waiting'}); return; }
  } catch { /* no worker: a plain reload takes the network version */ }
  reload();
}

/**
 * Watches for a new version: on resume (after resumeGapMs) and every intervalMs while visible; onReady() once a new
 * version is installed (switched on — controllerchange — or waiting behind a game mark).
 */
export function watchForUpdates({sw = globalThis.navigator?.serviceWorker, doc = globalThis.document, onReady,
  now = () => Date.now(), every = (fn, ms) => setInterval(fn, ms), check = UPDATE_CHECK} = {}) {
  if (!sw || !doc) return null;
  let had = Boolean(sw.controller), last = now();
  const ready = () => { if (pending) return; pending = true; onReady?.(); };
  sw.addEventListener('controllerchange', () => { if (had) ready(); had = true; });
  const look = async () => {
    last = now();
    const reg = await sw.getRegistration?.();
    await reg?.update?.();
    if (reg?.waiting && sw.controller) ready();
  };
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden && now() - last >= check.resumeGapMs) look().catch(() => {}); });
  every(() => { if (!doc.hidden) look().catch(() => {}); }, check.intervalMs);
  sw.getRegistration?.().then(reg => { if (reg?.waiting && sw.controller) ready(); }).catch(() => {});
  return {look};
}

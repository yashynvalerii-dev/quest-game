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

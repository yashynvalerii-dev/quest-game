// «Продолжить игру» on the start page (owner 2026-12-22): the installed app may open on the start page, and «Назад» from a
// game leads there too — the player must see the way back. The main-menu «Continue» of games: the last game this phone
// played is remembered (code and title only; the game itself is saved under its own key in play.js).
export const LAST_GAME_KEY = 'qg.play.last';
const CODE_RE = /^[A-Z0-9]{1,8}$/;

export function rememberGame(storage, {code, title = ''} = {}, now = Date.now()) {
  if (!CODE_RE.test(String(code || ''))) return;
  try { storage?.setItem(LAST_GAME_KEY, JSON.stringify({code, title: String(title || '').slice(0, 80), at: now})); } catch { /* private mode */ }
}

export function lastGame(storage) {
  try {
    const v = JSON.parse(storage?.getItem(LAST_GAME_KEY) || 'null');
    return v && CODE_RE.test(String(v.code || '')) ? {code: v.code, title: String(v.title || ''), at: Number(v.at) || 0} : null;
  } catch { return null; }
}

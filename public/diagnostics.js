// Local diagnostics: the last cloud and sign-in errors (code + message), kept on this device only.
// Lesson from Radar Fox: without them every failure costs the owner another trip with the phone.
const KEY = 'quest-game.diagnostics';
const MAX = 50;

export function record(kind, data = {}) {
  const entry = {at: new Date().toISOString(), kind, ...data};
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    list.push(entry);
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    // Storage may be blocked (private mode); the console still gets it.
  }
  console.warn('[QuestGame]', kind, data);
  return entry;
}

export function errorData(error) {
  return {code: String(error?.code || 'unknown'), message: String(error?.message || error).slice(0, 300)};
}

export function entries() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

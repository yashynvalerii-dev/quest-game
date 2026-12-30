// D-107: the player's own notification sounds — like a ringtone in the phone's settings (Telegram / WhatsApp custom
// notification tones). Per event: the standard sound, the player's own short file, or silence; plus vibration for
// the messages that matter outdoors (the phone in a pocket). Everything stays on this phone: the choice in
// localStorage, the files in IndexedDB (offline/db.js, store 'sounds'). Nothing goes to the cloud.
import {UI_SOUNDS, DETECTOR_SOUND} from '../engine/sounds.js';

/** The events a player can re-sound, in the order of the settings list. */
export const MY_SOUND_EVENTS = Object.freeze(['popup', 'ask', 'got', 'lost', 'refused', 'ping', 'detector', 'press']);
export const MY_SOUND_DEFAULT = Object.freeze({...UI_SOUNDS, detector: DETECTOR_SOUND});
export const MY_SOUND_MODES = Object.freeze(['default', 'file', 'off']);
/** Events that vibrate when vibration is on: the ones that ask for the player's attention. */
export const VIBRATE_EVENTS = Object.freeze(['popup', 'ask', 'ping']);
export const MAX_FILE_BYTES = 500 * 1024;
/** Repeating sounds (every press, the detector's beep) must stay short, or they pile up on each other. */
export const MAX_SECONDS = Object.freeze({press: 1, detector: 1, default: 5});
export const maxSeconds = event => MAX_SECONDS[event] ?? MAX_SECONDS.default;

const KEY = 'qg.sound.mine';
export const PREFS_DEFAULTS = Object.freeze({vibrate: true, events: {}});

/** A stored choice, cleaned: unknown events and modes dropped, a file mode kept only with its file's name. */
export function cleanPrefs(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const events = {};
  for (const e of MY_SOUND_EVENTS) {
    const v = o.events?.[e];
    if (!v || !MY_SOUND_MODES.includes(v.mode) || v.mode === 'default') continue;
    if (v.mode === 'file' && !(typeof v.name === 'string' && v.name)) continue;
    events[e] = v.mode === 'file' ? {mode: 'file', name: v.name.slice(0, 80)} : {mode: 'off'};
  }
  return {vibrate: o.vibrate !== false, events};
}

export function loadPrefs(storage = globalThis.localStorage) {
  try { return cleanPrefs(JSON.parse(storage?.getItem(KEY) || 'null')); } catch { return cleanPrefs(null); }
}
export function savePrefs(prefs, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(cleanPrefs(prefs))); } catch { /* private mode */ }
}
export const modeOf = (prefs, event) => prefs.events[event]?.mode || 'default';

/** Before reading a picked file: an audio file and not too big. Returns an error key or null. */
export function checkFile(file) {
  if (!file) return 'mysnd.err.none';
  if (file.type && !file.type.startsWith('audio/')) return 'mysnd.err.type';
  if (file.size > MAX_FILE_BYTES) return 'mysnd.err.size';
  return null;
}
/** After decoding: short enough for this event. */
export const checkLength = (event, seconds) => (Number.isFinite(seconds) && seconds <= maxSeconds(event) + 0.05 ? null : 'mysnd.err.long');

// Plays the interface sounds (public/engine/sounds.js) with Web Audio: decoded once, short, no delay. A phone lets a
// page sound only after a touch — the first press unlocks it. The player can switch sounds off (stored on the device).
import {SOUNDS} from '../engine/sounds.js';

const KEY = 'qg.sound';
let ctx = null;
const buffers = new Map();

export const soundUrl = name => `/assets/sounds/${name}.mp3`;
export function soundOn() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
export function setSoundOn(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } }

function audio() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
async function buffer(name) {
  if (!buffers.has(name)) {
    buffers.set(name, fetch(soundUrl(name)).then(r => r.arrayBuffer()).then(b => audio().decodeAudioData(b)).catch(() => { buffers.delete(name); return null; }));
  }
  return buffers.get(name);
}

/** Play one sound by its name; quietly nothing when off, unknown or not allowed yet. */
export async function playSound(name, {force = false} = {}) {
  if (!SOUNDS.includes(name) || (!force && !soundOn())) return false;
  const a = audio();
  if (!a) return false;
  const b = await buffer(name);
  if (!b) return false;
  const src = a.createBufferSource();
  src.buffer = b;
  src.connect(a.destination);
  src.start();
  return true;
}

/** The first touch anywhere allows sound on a phone (browser rule) and warms the press sound. */
export function unlockOnTouch(root = globalThis.document) {
  root?.addEventListener?.('pointerdown', () => { audio(); }, {once: true, capture: true});
}

/** All sounds into the offline cache (≈ 0.5 MB) — with «Скачать карту игры». */
export async function cacheSounds(cacheName) {
  const cache = await globalThis.caches?.open(cacheName);
  if (!cache) return 0;
  let n = 0;
  for (const name of SOUNDS) {
    const url = soundUrl(name);
    if (await cache.match(url)) continue;
    try { const r = await fetch(url); if (r.ok) { await cache.put(url, r); n++; } } catch { /* offline: next time */ }
  }
  return n;
}

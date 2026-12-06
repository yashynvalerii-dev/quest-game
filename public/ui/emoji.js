// Pictures for emoji (owner 2026-12-06): an icon field stays an emoji; where the phone or the studio shows it, it is
// drawn as a Fluent Emoji picture — the same on every phone, cached for play without a connection.
import MAP from './emoji-map.js';
import {h} from './h.js';

export const ASSET_CACHE = 'quest-game-assets';
const key = icon => String(icon || '').replace(/️/g, '').trim();

/** The picture's address for an emoji, or null (any other text stays text). */
export function emojiUrl(icon) {
  const code = MAP[key(icon)];
  return code ? `/assets/emoji/${code}.svg` : null;
}

/** An emoji as a picture (or as text when the library has no picture for it). */
export function pic(icon, cls = 'qg-emoji') {
  const url = emojiUrl(icon);
  if (!url) return icon ? h('span', {class: `${cls} is-text`}, String(icon)) : null;
  return h('img', {class: cls, src: url, alt: String(icon), draggable: 'false', decoding: 'async'});
}

/** «icon title» for a heading or a button: the picture, then the text. */
export function withPic(icon, text) {
  return [icon ? pic(icon) : null, icon ? ' ' : null, text];
}

/** Every emoji a quest uses (items, characters, indicators, popups in code) — for «Скачать карту игры». */
export function questEmoji(quest) {
  const out = new Set();
  const add = x => { if (emojiUrl(x)) out.add(emojiUrl(x)); };
  for (const list of [quest?.items, quest?.characters, quest?.hud]) for (const x of list || []) add(x.icon);
  // emoji written in the scenario's code (setItemIcon, popup titles…)
  for (const m of String(quest?.script?.code || '').matchAll(/\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu)) add(m[0]);
  return [...out];
}

/** Put the quest's pictures into the offline cache (the service worker serves them from there). */
export async function cacheQuestEmoji(quest) {
  const cache = await globalThis.caches?.open(ASSET_CACHE);
  if (!cache) return 0;
  let n = 0;
  for (const url of questEmoji(quest)) {
    if (await cache.match(url)) continue;
    try { const r = await fetch(url); if (r.ok) { await cache.put(url, r); n++; } } catch { /* offline: next time */ }
  }
  return n;
}

// The game pack (owner 2026-11-28, Э2 step 4 «автономность»): before the game the phone downloads everything it
// needs — the quest and the whole Broker area — with its size and progress, so the game runs without a connection.
// The area file goes into the same cache the Broker client uses (key = its SHA-256), checked before it is kept;
// the pack record (quest + area entry) goes to IndexedDB (public/offline/db.js). Tested: tests/pack.test.mjs.
import {t} from '../i18n.js';

export const AREA_CACHE = 'quest-game-areas';
export const cacheKeyOf = sha256 => `https://gamegis.cache/${sha256}`;

async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** "1,8 MB" in the locale's words */
export function sizeText(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return t('pack.kb', Math.max(1, Math.round(bytes / 1024)));
  return t('pack.mb', (bytes / 1024 / 1024).toFixed(1).replace('.', ','));
}

/**
 * Download one area file (manifest entry {id, path, sha256, bytes?}) mirror by mirror, with progress.
 * onProgress({done, total}) — total from the manifest or Content-Length (0 when unknown).
 * → {bytes}. Rejects when no mirror gives the right file.
 */
export async function downloadArea(entry, {mirrors, fetchImpl = globalThis.fetch, cache = null, onProgress = () => {}} = {}) {
  if (cache) {
    const hit = await cache.match(cacheKeyOf(entry.sha256)).catch(() => null);
    if (hit) {
      const got = new Uint8Array(await hit.arrayBuffer());
      if ((await sha256Hex(got)) === entry.sha256) { onProgress({done: got.length, total: got.length}); return {bytes: got.length, cached: true}; }
    }
  }
  const errors = [];
  for (const base of mirrors) {
    try {
      const res = await fetchImpl(new URL(entry.path, base).href);
      if (!res.ok) { errors.push(`HTTP ${res.status}`); continue; }
      const total = Number(entry.bytes) || Number(res.headers?.get?.('content-length')) || 0;
      const parts = [];
      let done = 0;
      onProgress({done, total});
      if (res.body?.getReader) {
        const reader = res.body.getReader();
        for (;;) {
          const {value, done: end} = await reader.read();
          if (end) break;
          parts.push(value); done += value.length;
          onProgress({done, total});
        }
      } else { const b = new Uint8Array(await res.arrayBuffer()); parts.push(b); done = b.length; }
      const bytes = new Uint8Array(done);
      let at = 0;
      for (const p of parts) { bytes.set(p, at); at += p.length; }
      if ((await sha256Hex(bytes)) !== entry.sha256) { errors.push('checksum mismatch'); continue; }
      if (cache) await cache.put(cacheKeyOf(entry.sha256), new Response(bytes));
      onProgress({done, total: done});
      return {bytes: done, cached: false};
    } catch (e) { errors.push(e?.message || String(e)); }
  }
  throw Object.assign(new Error(`area ${entry.id}: ${errors.join('; ')}`), {code: 'pack/download'});
}

/** The area from the pack's cached file, without any network: → the Broker area {id, bbox, elements…}. */
export async function readPackedArea(entry, {cache}) {
  const hit = cache && await cache.match(cacheKeyOf(entry.sha256)).catch(() => null);
  if (!hit) throw Object.assign(new Error(`area ${entry.id} is not downloaded`), {code: 'pack/missing'});
  const stream = new Blob([await hit.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

/** The pack record kept per quest: {questId, quest, area: {id, name, bbox, path, sha256, bytes}, savedAt, version}. */
export function packRecord(quest, entry, bytes, version) {
  return {questId: quest.id, quest, area: {id: entry.id, name: entry.name || entry.id, bbox: entry.bbox, path: entry.path, sha256: entry.sha256, bytes},
    savedAt: Date.now(), version};
}

/** Is the pack still the right one for this quest and area? (the quest changed → download again) */
export function packFits(record, quest, entry) {
  return Boolean(record && entry && record.area?.sha256 === entry.sha256 && JSON.stringify(record.quest) === JSON.stringify(quest));
}

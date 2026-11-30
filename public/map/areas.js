// Full-map areas from GameGIS Broker (client 1.9, vendored unchanged in public/vendor/gamegis-client.js).
// Broker delivers every OSM object of an ordered area; what we do with them is ours (owner decision 2026-11-19).
import {buildObjects} from './osm.js';
import {readPackedArea, AREA_CACHE} from '../offline/pack.js';
import {ORDER_APP} from './order.js';

// Same mirrors as Radar Fox (dev-hub/contracts/gamegis-tiles.md); the manifest may add more.
export const BROKER_MIRRORS = Object.freeze(['https://gamegis-tiles.pages.dev/', 'https://yashynvalerii-dev.github.io/gamegis-tiles/']);

/**
 * clientImpl is injectable for tests: () => Promise<{fullAreas(), getFullArea(id)}>.
 * packs (public/offline/db.js store 'packs'): without a connection the areas of downloaded game packs are used
 * (Э2 step 4); cacheImpl — the Cache Storage they live in.
 */
export function createAreaSource({clientImpl, packs = null, cacheImpl = () => globalThis.caches?.open(AREA_CACHE)} = {}) {
  let clientPromise = null;
  const built = new Map(); // id → Promise<{area, objects, byKey, relations, stats}>
  const client = () => (clientPromise ??= clientImpl ? clientImpl()
    : import('../vendor/gamegis-client.js').then(m => m.createTileClient({mirrors: [...BROKER_MIRRORS], cacheName: 'quest-game-areas'})));

  async function packedAreas() {
    if (!packs) return [];
    const seen = new Map();
    for (const r of await packs.all().catch(() => [])) if (r?.area?.id) seen.set(r.area.id, r.area);
    return [...seen.values()];
  }

  return {
    /** [{id, name, bbox}] — areas Broker has published. */
    async list() {
      try {
        const areas = await (await client()).fullAreas();
        return areas.map(a => ({id: a.id, name: a.name || a.id, bbox: a.bbox}));
      } catch (error) {
        const offline = await packedAreas();
        if (!offline.length) throw error;
        return offline.map(a => ({id: a.id, name: a.name || a.id, bbox: a.bbox, offline: true}));
      }
    },
    // K3.3 (client 1.9): what an order would give, the order itself, and its status
    async estimate(bbox) { return (await client()).estimateFullArea({bbox}); },
    async order({bbox, freezeUntil, replaces, extends: ext}) {
      return (await client()).orderFullArea({bbox, app: ORDER_APP, ...(freezeUntil ? {freezeUntil} : {}), ...(replaces ? {replaces} : {}), ...(ext ? {extends: ext} : {})});
    },
    async orderStatus(orderId) { return (await client()).fullAreaOrder(orderId); },
    /** The raw manifest entry {id, path, sha256, bbox, …} — what a game pack downloads. */
    async entry(id) {
      return (await (await client()).fullAreas()).find(a => a.id === id) || null;
    },
    /** Objects of one area, built once per page. Rejects when Broker is unreachable. */
    load(id) {
      if (!built.has(id)) {
        const p = (async () => {
          let area;
          try { area = await (await client()).getFullArea(id); } catch (error) {
            // no connection: the area of a downloaded game pack
            const packed = (await packedAreas()).find(a => a.id === id);
            if (!packed) throw error;
            area = await readPackedArea(packed, {cache: await cacheImpl()});
          }
          if (!area) throw Object.assign(new Error(`no area ${id}`), {code: 'area/not-found'});
          return {area: {id: area.id, bbox: area.bbox, dataTimestamp: area.dataTimestamp, license: area.license}, ...buildObjects(area)};
        })();
        p.catch(() => built.delete(id)); // a failed load may be retried
        built.set(id, p);
      }
      return built.get(id);
    },
  };
}

/** Do two bboxes {south, west, north, east} overlap? */
export function overlaps(a, b) {
  return Boolean(a && b) && a.south <= b.north && b.south <= a.north && a.west <= b.east && b.west <= a.east;
}

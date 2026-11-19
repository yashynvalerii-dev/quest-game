// Full-map areas from GameGIS Broker (client 1.8, vendored unchanged in public/vendor/gamegis-client.js).
// Broker delivers every OSM object of an ordered area; what we do with them is ours (owner decision 2026-11-19).
import {buildObjects} from './osm.js';

// Same mirrors as Radar Fox (dev-hub/contracts/gamegis-tiles.md); the manifest may add more.
export const BROKER_MIRRORS = Object.freeze(['https://gamegis-tiles.pages.dev/', 'https://yashynvalerii-dev.github.io/gamegis-tiles/']);

/** clientImpl is injectable for tests: () => Promise<{fullAreas(), getFullArea(id)}>. */
export function createAreaSource({clientImpl} = {}) {
  let clientPromise = null;
  const built = new Map(); // id → Promise<{area, objects, byKey, relations, stats}>
  const client = () => (clientPromise ??= clientImpl ? clientImpl()
    : import('../vendor/gamegis-client.js').then(m => m.createTileClient({mirrors: [...BROKER_MIRRORS], cacheName: 'quest-game-areas'})));

  return {
    /** [{id, name, bbox}] — areas Broker has published. */
    async list() {
      const areas = await (await client()).fullAreas();
      return areas.map(a => ({id: a.id, name: a.name || a.id, bbox: a.bbox}));
    },
    /** Objects of one area, built once per page. Rejects when Broker is unreachable. */
    load(id) {
      if (!built.has(id)) {
        const p = (async () => {
          const area = await (await client()).getFullArea(id);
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

// What the player's map shows (owner 2026-11-28, Э2 step 3) — pure, tested in tests/playermap.test.mjs.
// Current tasks by their «по пути видно» setting: only 'map-point' puts the place on the map ('text' and 'distance'
// keep it secret); done tasks with a place — grey; eggs (hidden tasks) never. Settings: layers and size, kept on
// the phone.

/** → [{id, title, place, status: 'active'|'done'}] */
export function playerPlaces(quest, view, state) {
  const out = [];
  const seen = new Set();
  for (const it of view?.items || []) {
    if (it.kind !== 'task' || it.hidden || it.show !== 'map-point' || !Number.isFinite(it.place?.lat)) continue;
    out.push({id: it.id, title: it.title, place: it.place, status: 'active'});
    seen.add(it.id);
  }
  for (const n of quest?.nodes || []) {
    if (n.type !== 'task' || n.hidden || seen.has(n.id) || !state?.done?.[n.id] || !Number.isFinite(n.place?.lat)) continue;
    // a done task shows only if the player could see its place (it was on the map); others stay secret
    if ((n.show?.mode || 'text') !== 'map-point') continue;
    out.push({id: n.id, title: n.title || '', place: n.place, status: 'done'});
  }
  return out;
}

export const SIZES = Object.freeze({small: 0.85, normal: 1, large: 1.3});
const KEY = 'qg.player.map';
const DEFAULTS = Object.freeze({osm: true, objects: true, names: true, size: 'normal'});

/** Settings of this phone: {osm, objects, names, size}. Game names and labels have no switch: always shown. */
export function loadMapSettings(storage = globalThis.localStorage) {
  let saved = null;
  try { saved = JSON.parse(storage?.getItem(KEY) || 'null'); } catch {}
  const s = {...DEFAULTS};
  if (saved && typeof saved === 'object') {
    for (const k of ['osm', 'objects', 'names']) if (typeof saved[k] === 'boolean') s[k] = saved[k];
    if (Object.hasOwn(SIZES, saved.size)) s.size = saved.size;
  }
  // with both maps off nothing is left to walk by: our map comes back
  if (!s.osm && !s.objects) s.objects = true;
  return s;
}

export function saveMapSettings(settings, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(settings)); } catch {}
}

// Human words for OSM objects in the constructor: type line ("Здание · 5 этажей") and the real name.
// Words live in public/locales/ru-osm.js; unknown tags fall back to the raw "key=value" — the organizer sees the truth.
import {t, hasKey} from '../i18n.js';
import {mainTag} from './osm.js';

/** Locale key for the object's type: 'osm.t.k=v' when known, else 'osm.k.k' (the key's word), else ''. */
export function typeKey(tags = {}) {
  const main = mainTag(tags);
  if (!main) return '';
  const [k, v] = main;
  if (hasKey(`osm.t.${k}=${v}`)) return `osm.t.${k}=${v}`;
  if (hasKey(`osm.k.${k}`)) return `osm.k.${k}`;
  return '';
}

export function typeText(o) {
  const main = mainTag(o.tags);
  if (!main) return t(o.type === 'node' ? 'osm.untagged.node' : o.type === 'way' ? 'osm.untagged.way' : 'osm.untagged.relation');
  const key = typeKey(o.tags);
  if (!key) return `${main[0]}=${main[1]}`;
  return key.startsWith('osm.k.') && main[1] !== 'yes' ? `${t(key)}: ${main[1]}` : t(key);
}

/** Short extra facts for the hover line and card subtitle. */
export function detailsText(o) {
  const tg = o.tags;
  const bits = [];
  if (tg['building:levels']) bits.push(t('osm.levels', tg['building:levels']));
  if (tg.surface) bits.push(t('osm.surface', tg.surface));
  if (tg['addr:street']) bits.push([tg['addr:street'], tg['addr:housenumber']].filter(Boolean).join(' '));
  if (tg.ref && !tg.name) bits.push(t('osm.ref', tg.ref));
  return bits.join(' · ');
}

/** "Name — type" or just the type: what the organizer reads when hovering. */
export function titleText(o) {
  const type = typeText(o);
  return o.tags.name ? `${o.tags.name} — ${type}` : type;
}

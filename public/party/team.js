// Teams of a party (stage 5a, owner 2026-12-06: «Возьмём проверенное решение из игровой индустрии»). The proven
// patterns: teammates on the map (squad markers — Battlefield, PUBG, Fortnite, Pokémon Go Campfire) and the ping
// system (Apex Legends 2019 → Fortnite, Valorant…): one tap puts a short-lived team marker «сюда / опасность / нашёл /
// помощь» with a sound, seen by the team only, «👍 Вижу». Taken from our field-tested Trip Group («Внимание», D3) —
// copied, Trip Group itself is untouched. Pure: the lab (and later the cloud, Realtime Database) holds the party.

export const PING_KINDS = Object.freeze({here: '📍', danger: '⚠️', found: '💎', help: '🆘'});
export const PING_TTL_MS = 90 * 1000; // a ping lives a minute and a half
export const PING_EVERY_MS = 10 * 1000; // one player — one ping per 10 s (Trip Group: 2 min for alerts; pings are lighter)
export const TEAMS = Object.freeze(['A', 'B', 'C', 'D']);
export const MATES_MODES = Object.freeze(['team', 'all', 'none']);
export const OFFLINE_MS = 5 * 60 * 1000; // grey after 5 min without a fix (Trip Group)

export const newParty = () => ({pings: [], seq: 0});

/** A ping by `by` (of `team`) at {lat, lon}: → {party, ping} or {party, error: 'kind' | 'often' | 'place'}. */
export function addPing(party, {by, team, kind, lat, lon, now}) {
  if (!PING_KINDS[kind]) return {party, error: 'kind'};
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return {party, error: 'place'};
  const last = party.pings.filter(p => p.by === by).reduce((m, p) => Math.max(m, p.at), -Infinity);
  if (now - last < PING_EVERY_MS) return {party, error: 'often'};
  const ping = {id: `ping${party.seq + 1}`, by, team, kind, lat, lon, at: now, seen: [by]};
  const pings = [...party.pings.filter(p => now - p.at < PING_TTL_MS), ping];
  return {party: {...party, seq: party.seq + 1, pings}, ping};
}

/** «× убрать»: the author takes his own ping back before it fades (as a second press cancels a ping in Apex Legends). */
export function unPing(party, id, who) {
  return {...party, pings: party.pings.filter(p => !(p.id === id && p.by === who))};
}

/** «👍 Вижу». */
export function seePing(party, id, who) {
  return {...party, pings: party.pings.map(p => (p.id === id && !p.seen.includes(who) ? {...p, seen: [...p.seen, who]} : p))};
}

/** The pings a member sees now: his team's, alive, newest first. */
export function pingsFor(party, team, now) {
  return party.pings.filter(p => p.team === team && now - p.at < PING_TTL_MS).sort((a, b) => b.at - a.at);
}

/**
 * Who a member sees on the map: mode 'team' — teammates, 'all' — everybody, 'none' — nobody (the scenario decides).
 * members: [{id, name, team, color, fix: {lat, lon, at}|null}] → [{id, name, team, mate, lat, lon, stale}]
 */
export function visibleMembers(members, me, mode, now) {
  const self = members.find(m => m.id === me);
  if (!self || mode === 'none') return [];
  return members.filter(m => m.id !== me && m.fix && (mode === 'all' || m.team === self.team))
    .map(m => ({id: m.id, name: m.name, team: m.team, color: m.color, mate: m.team === self.team, lat: m.fix.lat, lon: m.fix.lon,
      stale: now - (m.fix.at ?? now) > OFFLINE_MS}));
}

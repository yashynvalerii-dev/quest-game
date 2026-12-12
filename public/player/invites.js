// D-055 (owner 2026-12-12): the invitation to act. When the player stands where something can be done now (a zone
// with a card, a character to talk to, a thing to take, the place of an open task) the «Сейчас» tab gets a counter
// of the invitations he has not seen yet — the unread badge of Material / iOS messengers — and the place on the map
// changes its look and opens «Сейчас» on a tap (a Pokémon GO stop in range, an Ingress portal, the «!» over an MMO NPC).
// A hidden zone or character never invites; the scenarist switches a zone's or character's invitation off
// (the editor's flag, enableInvite / disableInvite). Pure functions: the hosts (play.js, the lab) keep the state.

/** Keys of the invitations now: what «Сейчас» shows because of where the player stands. */
export function invitesOf(view) {
  if (!view || view.ended) return [];
  const keys = [];
  for (const n of view.near || []) if (n.invite !== false) keys.push(`${n.kind}:${n.id}`);
  for (const i of view.items || []) if (i.kind === 'task' && i.inside && Number.isFinite(i.place?.lat)) keys.push(`task:${i.id}`);
  return keys;
}

// its own vibration pattern (owner 22:16): short-short-long — unlike the zone's double buzz [120, 60, 120]
export const INVITE_VIBRATION = Object.freeze([60, 50, 60, 50, 220]);

export const EMPTY_BADGE = Object.freeze({seen: [], unseen: []});

/**
 * One step of the counter. state — {seen, unseen} (from the last step or EMPTY_BADGE); keys — invitesOf(view) now;
 * onNow — the player looks at «Сейчас» (he sees everything there). Returns {state, count, added}: added — the
 * invitations that are new since the last step, on any tab (the host vibrates once for them).
 * An invitation that is gone leaves the «seen» list too: when the player comes back, it invites again (a new message).
 */
export function badgeStep(state, keys, onNow) {
  const prev = new Set([...(state?.seen || []), ...(state?.unseen || [])]);
  const added = keys.filter(k => !prev.has(k));
  if (onNow) return {state: {seen: [...keys], unseen: []}, count: 0, added};
  const now = new Set(keys);
  const seen = (state?.seen || []).filter(k => now.has(k));
  const known = new Set(seen);
  const unseen = keys.filter(k => !known.has(k));
  return {state: {seen, unseen}, count: unseen.length, added};
}

/** What a badge shows: nothing, a number, or «9+» (as messengers). */
export const badgeText = n => (n > 9 ? '9+' : n > 0 ? String(n) : '');

/**
 * The tappable places on the player's map: characters with something to do, zones with a card, the shown places of
 * open tasks (shownTasks — ids the map draws; a task whose place is not shown is never revealed by its spot).
 * ready — the player is in range (it is one of the invitations); the map opens «Сейчас» or says «подойди ближе».
 */
export function spotsOf(view, shownTasks = []) {
  if (!view || view.ended) return [];
  const ready = new Set(invitesOf(view));
  const ok = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);
  const spots = [];
  for (const c of view.chars || []) {
    if (c.act && c.invite !== false && ok(c.place)) spots.push({key: `char:${c.id}`, icon: c.icon || '🧑', title: c.title || '', place: c.place, ready: ready.has(`char:${c.id}`)});
  }
  for (const z of view.zones || []) {
    if (z.card && !z.off && z.invite !== false && ok(z.place)) spots.push({key: `zone:${z.id}`, icon: z.icon || '📍', title: z.title || '', place: z.place, ready: ready.has(`zone:${z.id}`)});
  }
  const shown = new Set(shownTasks);
  for (const i of view.items || []) {
    if (i.kind === 'task' && shown.has(i.id) && ok(i.place)) spots.push({key: `task:${i.id}`, icon: '🎯', title: i.title || '', place: i.place, ready: ready.has(`task:${i.id}`)});
  }
  return spots;
}

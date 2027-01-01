// D-055 (owner 2026-12-12): the invitation to act. When the player stands where something can be done now (a zone
// with a card, a character to talk to, a thing to take, the place of an open task) the «Сейчас» tab gets a counter
// of the invitations he has not seen yet — the unread badge of Material / iOS messengers — and the place on the map
// changes its look and opens «Сейчас» on a tap (a Pokémon GO stop in range, an Ingress portal, the «!» over an MMO NPC).
// A hidden zone or character never invites; the scenarist switches a zone's or character's invitation off
// (the editor's flag, enableInvite / disableInvite). Pure functions: the hosts (play.js, the lab) keep the state.

/** Keys of the invitations now: what «Сейчас» shows because of where the player stands, and the questions waiting. */
export function invitesOf(view) {
  if (!view || view.ended) return [];
  const keys = [];
  for (const n of view.near || []) if (n.invite !== false) keys.push(`${n.kind}:${n.id}`);
  for (const i of view.items || []) if (i.kind === 'task' && i.inside && Number.isFinite(i.place?.lat)) keys.push(`task:${i.id}`);
  // a question of the scenario (ask(), often from onEnter of a zone with no card) and a choice of the story wait for
  // the player wherever he is — an unread message; the same id still open is the same invitation (no second buzz)
  for (const q of view.asks || []) keys.push(`ask:${q.id}`);
  for (const i of view.items || []) if (i.kind === 'choice') keys.push(`choice:${i.id}`);
  return keys;
}

// its own vibration pattern (owner 22:16): short-short-long — unlike the zone's double buzz [120, 60, 120]
export const INVITE_VIBRATION = Object.freeze([60, 50, 60, 50, 220]);
// a «strong» question (owner 2027-01-01, «ткнуть носом»): the same call, twice — unlike any other buzz
export const STRONG_VIBRATION = Object.freeze([60, 50, 60, 50, 220, 120, 60, 50, 60, 50, 220]);

/** The question text without its own heading (D-112: no double labels): «Почтовый тайник: забрать?» under «Почтовый тайник» → «Забрать?». */
export function withoutTitle(text, title) {
  const s = String(text || ''), tt = String(title || '').trim();
  if (!tt || !s.toLowerCase().startsWith(tt.toLowerCase())) return s;
  const rest = s.slice(tt.length).replace(/^\s*[:—–-]\s*/, '');
  return rest && rest !== s.slice(tt.length) ? rest.charAt(0).toUpperCase() + rest.slice(1) : s;
}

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

/**
 * The one action where the player stands (owner 2027-01-01: the contextual invitation covers every cache and every
 * interaction without extra conditions) — a thing to take, a zone with a single button on: [{key, obj, command, title,
 * icon, label}]. The contextual action prompt of games («[E] Подобрать», Pokémon GO's stop in range). Characters are
 * left out (their «нажми» on the map), as are grey buttons, buttons that need a thing to use (their target is chosen in
 * «Сейчас») and objects with more than one button on — there the choice is the player's, in «Сейчас».
 */
export function nearActions(view) {
  const out = [];
  if (!view || view.ended) return out;
  for (const n of view.near || []) {
    if (n.kind === 'char' || n.invite === false || n.locked) continue;
    const on = (n.commands || []).filter(c => !c.off);
    if (on.length !== 1 || on[0].with) continue;
    out.push({key: `${n.kind}:${n.id}`, obj: n.id, command: on[0].id, title: n.title || n.id, icon: n.icon || '', label: on[0].title || null});
  }
  return out;
}

/**
 * The questions not seen yet, for the strip over the map (the heads-up notification with an action, Material
 * snackbar): [{key, text, from}] — the question's own words only (a hidden zone is never named or marked).
 */
export function waitingQuestions(view, unseen = []) {
  const left = new Set(unseen);
  const out = [];
  for (const q of view?.asks || []) if (left.has(`ask:${q.id}`)) out.push({key: `ask:${q.id}`, id: q.id, text: q.text || '', from: q.from || null, options: q.options || [], emphasis: q.emphasis || 'normal'});
  for (const i of view?.items || []) if (i.kind === 'choice' && left.has(`choice:${i.id}`)) out.push({key: `choice:${i.id}`, text: i.title || i.text || '', from: null});
  return out;
}

/** The longest answer that still fits as a button on the map strip, and how many of them. */
export const QUICK_ANSWERS = {max: 3, chars: 16};
/**
 * D-112 (owner 2026-12-31): one short question waiting over the map is answered right on the strip — the contextual
 * prompt of games («Обыскать?» → [Обыскать] [Отмена]), no jump to «Сейчас». Several questions, a choice of the story or
 * long answers keep «Ответить». → [{label, option}] or null.
 */
export function quickAnswers(list) {
  if (list?.length !== 1 || !list[0].key?.startsWith('ask:')) return null;
  const opts = list[0].options || [];
  if (!opts.length || opts.length > QUICK_ANSWERS.max || opts.some(o => String(o).length > QUICK_ANSWERS.chars)) return null;
  return opts.map((label, option) => ({label: String(label), option}));
}

/**
 * A tap on a ready badge (owner 2026-12-30, D-109): a character's «нажми» opens the talk at once — as tapping an NPC in
 * RPGs; any other place opens «Сейчас». → the game event, or null (then «Сейчас»). Only when its talk button is there
 * and not grey (the reason stays readable in «Сейчас»).
 */
export function tapAction(sp, view) {
  if (!sp?.key?.startsWith('char:')) return null;
  const id = sp.key.slice(5);
  const o = (view?.near || []).find(x => x.id === id);
  const talk = o?.commands?.find(c => c.id === 'talk');
  return talk && talk.off == null ? {type: 'command', obj: id, command: 'talk'} : null;
}

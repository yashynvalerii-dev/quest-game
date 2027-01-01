// «Панель игрока» (HUD, Free Play stage 4, owner «Согласен» 2026-12-05 23:58): indicators the scenarist sets up in the
// studio — what to show (a variable, an activity's points or time, a timer, items in the backpack, an item's property)
// and how (a number, a bar with a maximum, text, yes/no). The panel reads the game state itself: no block has to
// «update» it. Blocks only show / hide an indicator and change its colour or maximum (st.hud). Pure; tests/hud.test.mjs.

export const HUD_SOURCES = Object.freeze(['var', 'actPoints', 'actTime', 'timer', 'items', 'prop', 'distance']);
export const HUD_SHOWS = Object.freeze(['number', 'bar', 'text', 'bool']);
export const HUD_LIMITS = Object.freeze({indicators: 20, title: 40, icon: 16});

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));

/** The value of one indicator now: {value} or, for a running clock, {from} / {until} (the screen ticks it). */
export function hudValue(ind, st, {distanceTo = () => null} = {}) {
  const s = ind.source || {};
  if (s.kind === 'var') return {value: st.vars?.[s.ref] ?? null};
  if (s.kind === 'actPoints') return {value: st.acts?.[s.ref]?.points ?? 0};
  if (s.kind === 'actTime') {
    const a = st.acts?.[s.ref];
    if (!a) return {value: 0};
    return a.state === 'running' ? {from: a.since} : {value: Math.round((a.at - a.since) / 1000)};
  }
  if (s.kind === 'timer') { const due = st.timers?.[s.ref]; return Number.isFinite(due) ? {until: due} : {value: 0}; }
  if (s.kind === 'items') {
    const all = Object.entries(st.items || {}).filter(([, it]) => it.at === 'player');
    return {value: s.ref ? all.filter(([id, it]) => id === s.ref || it.tpl === s.ref).length : all.length};
  }
  if (s.kind === 'prop') return {value: st.items?.[s.ref]?.props?.[s.prop] ?? null};
  if (s.kind === 'distance') return {value: distanceTo(String(s.ref ?? ''))}; // metres to a zone / step / character / thing
  return {value: null};
}

/** The panel as the phone draws it: visible indicators in order, with the blocks' changes (shown, colour, max). */
/** Where an indicator lives: on the bar over the map, or in the player's passport (the «Рюкзак» tab). */
export const HUD_PLACES = Object.freeze(['bar', 'passport']);
export function hudView(quest, st, opts = {}) {
  const out = [];
  for (const ind of quest.hud || []) {
    const over = st.hud?.[ind.id] || {};
    if (!(over.shown ?? ind.visible !== false)) continue;
    const max = num(over.max ?? ind.max);
    out.push({id: ind.id, title: ind.title || '', icon: ind.icon || '', show: ind.show || 'number', place: ind.place || 'bar',
      clock: ['actTime', 'timer'].includes(ind.source?.kind),
      ...hudValue(ind, st, opts), ...(Number.isFinite(max) && max > 0 ? {max} : {}),
      ...(Number.isFinite(num(ind.low)) && ind.low !== undefined && ind.low !== null ? {low: num(ind.low)} : {}),
      ...(over.color || ind.color ? {color: over.color || ind.color} : {})});
  }
  return out;
}

/** What the screen writes for an indicator at `now` (clocks tick): {text, ratio?, low}. */
export function hudShown(item, now) {
  let v = item.value;
  if (Number.isFinite(item.until)) v = Math.max(0, Math.ceil((item.until - now) / 1000));
  else if (Number.isFinite(item.from)) v = Math.max(0, Math.floor((now - item.from) / 1000));
  const n = num(v);
  const low = Number.isFinite(item.low) && Number.isFinite(n) && n < item.low;
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  if (item.show === 'bool') return {text: v ? '✓' : '✗', low};
  // D-079: a sensor in hand — «72%» with a bar; no fresh GPS — «нет GPS» is the screen's word (value null → «—»)
  if (item.show === 'percent') return Number.isFinite(n) && v !== null ? {text: `${Math.round(n)}%`, ratio: Math.max(0, Math.min(1, n / 100)), low} : {text: '—', low};
  if (item.show === 'text') return {text: v === null || v === undefined ? '—' : String(Array.isArray(v) ? v.join(', ') : v), low};
  const text = v === null || v === undefined || !Number.isFinite(n) ? '—' : item.clock ? clock(n) : String(Math.round(n * 100) / 100);
  if (item.show === 'bar' && Number.isFinite(item.max)) return {text: `${text} / ${item.clock ? clock(item.max) : item.max}`, ratio: Math.max(0, Math.min(1, (n || 0) / item.max)), low};
  return {text, low};
}

/** Validation of quest.hud (format.js): err(code, params). */
export function checkHud(quest, err) {
  if (quest.hud === undefined) return;
  if (!Array.isArray(quest.hud) || quest.hud.length > HUD_LIMITS.indicators) { err('quest.hud', {max: HUD_LIMITS.indicators}); return; }
  const ids = new Set();
  const vars = new Set((quest.vars || []).map(v => v.id));
  const acts = new Set((quest.activities || []).map(a => a.id));
  const items = new Set((quest.items || []).map(i => i.id));
  for (const ind of quest.hud) {
    const id = String(ind?.id ?? '');
    if (!ind || typeof ind !== 'object' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || ids.has(id)) { err('hud.id', {id}); continue; }
    ids.add(id);
    const name = ind.title || id;
    if (typeof ind.title !== 'string' || !ind.title.trim() || ind.title.length > HUD_LIMITS.title) err('hud.title', {id});
    if (ind.icon !== undefined && (typeof ind.icon !== 'string' || ind.icon.length > HUD_LIMITS.icon)) err('hud.title', {id});
    if (ind.show !== undefined && !HUD_SHOWS.includes(ind.show)) err('hud.show', {id: name});
    // owner 2027-01-01: where it lives — «bar» over the map (what the next step depends on) or «passport» (rank, reputation)
    if (ind.place !== undefined && !HUD_PLACES.includes(ind.place)) err('hud.show', {id: name});
    const s = ind.source;
    if (!s || !HUD_SOURCES.includes(s.kind)) { err('hud.source', {id: name}); continue; }
    if (s.kind === 'var' && !vars.has(s.ref)) err('hud.ref', {id: name, ref: String(s.ref ?? '')});
    if ((s.kind === 'actPoints' || s.kind === 'actTime') && !acts.has(s.ref)) err('hud.ref', {id: name, ref: String(s.ref ?? '')});
    if (s.kind === 'timer' && !(typeof s.ref === 'string' && s.ref.trim())) err('hud.ref', {id: name, ref: ''});
    if (s.kind === 'items' && s.ref && !items.has(s.ref)) err('hud.ref', {id: name, ref: String(s.ref)});
    if (s.kind === 'prop' && (!items.has(s.ref) || !(typeof s.prop === 'string' && s.prop.trim()))) err('hud.ref', {id: name, ref: `${s.ref ?? ''}.${s.prop ?? ''}`});
    if (s.kind === 'distance') {
      const goals = new Set([...(quest.zones || []), ...(quest.nodes || []).filter(n => n.place), ...(quest.characters || []), ...(quest.items || []).filter(i => i.of)].map(x => x.id));
      if (!goals.has(s.ref)) err('hud.ref', {id: name, ref: String(s.ref ?? '')});
    }
    if (ind.show === 'bar' && !(Number.isFinite(ind.max) && ind.max > 0)) err('hud.max', {id: name});
    if (ind.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(ind.color))) err('hud.color', {id: name});
  }
}

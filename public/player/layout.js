// «Раскладка у тестировщика» (D-110, owner 2026-12-31 / 2027-01-02): the tester's world as the organizer sees it in the
// studio — where every point stands now (after «Не могу подойти» too, with its reason), what is on the player's map,
// the current goal, the steps done, where the tester was last and his way. It travels inside the field report
// (testReports.layout, a JSON text ≤ 60 000 signs, firestore.rules); only the organizer reads it. The tester knows: the
// memo says the organizer sees the world's layout. Pure logic (tests/tester-layout.test.mjs).

export const LAYOUT = Object.freeze({v: 1, trail: 300, size: 60000});
const r6 = x => Math.round(x * 1e6) / 1e6;
const place = p => (p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? p : null);

/** quest + state + view (+ the field track) → the layout object. */
export function layoutOf(quest, st, view, track = []) {
  const zones = [];
  for (const z of quest.zones || []) {
    const s = st.zones?.[z.id] || {}, p = place(s.place || z.place);
    if (!p) continue;
    zones.push({id: z.id, t: String(s.title ?? z.title ?? z.id).slice(0, 60), lat: r6(p.lat), lon: r6(p.lon), r: Math.round(p.radiusM || 10),
      shown: s.shown ?? Boolean(z.visible), on: !s.off, in: Boolean(s.inside), moved: s.moved || 0, why: String(s.why || ''),
      goal: st.nav?.target === z.id});
  }
  const chars = [];
  for (const c of quest.characters || []) {
    const s = st.chars?.[c.id] || {}, p = place(s.place || c.place);
    if (p) chars.push({id: c.id, t: String(c.title || c.id).slice(0, 40), icon: c.icon || '🧑', lat: r6(p.lat), lon: r6(p.lon), shown: s.visible ?? Boolean(c.visible)});
  }
  const acts = (view?.activities || []).filter(a => a.state !== 'idle').map(a => ({id: a.id, t: a.title, state: a.state,
    steps: (a.tasks || []).map(x => ({t: x.title, done: x.done || (x.open ? 'open' : null)}))}));
  const goal = (view?.items || []).find(i => i.kind === 'task');
  const every = Math.max(1, Math.ceil(track.length / LAYOUT.trail));
  const trail = track.filter((_, i) => i % every === 0 || i === track.length - 1).map(p => [r6(p.lat), r6(p.lon)]);
  const me = st.pos && Number.isFinite(st.pos.lat) ? {lat: r6(st.pos.lat), lon: r6(st.pos.lon), acc: Math.round(st.pos.accuracy ?? 0), at: st.pos.at ?? null} : null;
  return {v: LAYOUT.v, quest: {id: quest.id, t: quest.title}, me, goal: goal ? {t: goal.title, text: String(goal.text || '').slice(0, 300)} : null,
    nav: st.nav?.target || null, zones, chars, acts, trail};
}

/** The layout as the report's text: JSON, under the rules' limit (the way is dropped first, then halved). */
export function layoutText(layout) {
  let s = JSON.stringify(layout);
  if (s.length <= LAYOUT.size) return s;
  s = JSON.stringify({...layout, trail: layout.trail.filter((_, i) => i % 3 === 0)});
  if (s.length <= LAYOUT.size) return s;
  return JSON.stringify({...layout, trail: [], acts: layout.acts.map(a => ({...a, steps: []}))}).slice(0, LAYOUT.size);
}

/** The studio's side: report documents → the list, newest first; a broken layout → null (the list still shows the report). */
export function cleanReports(docs) {
  return (docs || []).map(d => {
    let layout = null;
    try { const x = JSON.parse(d.layout || 'null'); if (x && x.v === LAYOUT.v && Array.isArray(x.zones)) layout = x; } catch { /* a report without a layout */ }
    const steps = (layout?.acts || []).flatMap(a => a.steps);
    return {id: d.id, title: String(d.title || d.questId || '').slice(0, 120), name: String(d.name || '').slice(0, 60), version: String(d.version || ''),
      updatedAt: Number(d.updatedAt) || 0, startedAt: Number(d.startedAt) || 0, layout,
      done: steps.filter(s => s.done === 'ok').length, of: steps.length};
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}

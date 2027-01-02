// The map «Собрать вокруг меня» lays the world on (owner 2027-01-02, D-118): Broker's full map — fences, entrances,
// «private» and «no access» — so no point lands on someone's land; the light OpenFreeMap map only when Broker cannot
// give it. An area Broker already has that covers the ~1 km around the player is used as is; otherwise the ~1 km box is
// ordered (Broker's planner builds it in 3–10 minutes) and waited for, with «don't wait» at hand. The owner's safeguard:
// testers start from a public place (a square, a park), never from home — the area's box is public on gamegis-tiles.
// Pure flow: the sources are injected (tests/around-map.test.mjs).

export const AROUND_MAP = Object.freeze({pollMs: 20000, waitMs: 15 * 60000, memoryKey: 'qg.around.order'});

const contains = (a, b) => a && b && a.south <= b.south && a.north >= b.north && a.west <= b.west && a.east >= b.east;

/**
 * {box, areas (public/map/areas.js source), light (OpenFreeMap loader), onStatus(code, data), skipped() → bool,
 *  sleep(ms), storage} → {objects, source: 'broker' | 'light', areaId?, why?}
 * Status codes: 'broker-load', 'broker-order', 'broker-wait' ({waitedMs}), 'light' ({why}).
 */
export async function aroundObjects({box, areas, light, onStatus = () => {}, skipped = () => false, sleep = ms => new Promise(r => setTimeout(r, ms)),
  storage = globalThis.localStorage, now = () => Date.now(), pollMs = AROUND_MAP.pollMs, waitMs = AROUND_MAP.waitMs}) {
  const fallback = async why => { onStatus('light', {why}); return {objects: await light.load(box, {max: 9}), source: 'light', why}; };
  const fromBroker = async id => { onStatus('broker-load'); const a = await areas.load(id); return {objects: a.objects, source: 'broker', areaId: id}; };
  if (!areas) return fallback('no-broker');
  let list;
  try { list = await areas.list(); } catch { return fallback('offline'); }
  const have = list.find(a => !a.offline && contains(a.bbox, box));
  if (have) { try { return await fromBroker(have.id); } catch { return fallback('load-failed'); } }

  // an order of this place already on its way (the window was closed and opened again) is waited for, not repeated
  let order = null;
  try { const o = JSON.parse(storage?.getItem(AROUND_MAP.memoryKey) || 'null'); if (o && contains(o.bbox, box) && now() - o.at < waitMs) order = o; } catch { /* none */ }
  if (!order) {
    let est;
    try { est = await areas.estimate(box); } catch { return fallback('offline'); }
    if (est.rejected) return fallback('too-big');
    if (est.needsOwner?.length) return fallback(est.needsOwner.includes('NEW_LAND') ? 'new-land' : 'needs-owner');
    let r;
    try { r = await areas.order({bbox: box}); } catch { return fallback('offline'); }
    if (!r?.sent) return fallback('not-sent');
    order = {orderId: r.orderId, bbox: box, at: now()};
    try { storage?.setItem(AROUND_MAP.memoryKey, JSON.stringify(order)); } catch { /* private mode */ }
    onStatus('broker-order');
  }
  const done = () => { try { storage?.removeItem(AROUND_MAP.memoryKey); } catch { /* private mode */ } };
  while (now() - order.at < waitMs) {
    onStatus('broker-wait', {waitedMs: now() - order.at});
    let s = null;
    try { s = await areas.orderStatus(order.orderId); } catch { /* a missed poll; the next one */ }
    if (s?.status === 'READY' && s.areaId) { done(); try { return await fromBroker(s.areaId); } catch { return fallback('load-failed'); } }
    if (s?.status === 'REJECTED' || s?.status === 'NEEDS_OWNER') { done(); return fallback(s.status === 'REJECTED' ? 'rejected' : 'needs-owner'); }
    if (skipped()) return fallback('skipped'); // the order stays: next time the ready area is used
    await sleep(pollMs);
    if (skipped()) return fallback('skipped');
  }
  done();
  return fallback('timeout');
}

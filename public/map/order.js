// K3.3 — ordering a full-map area from Broker inside the studio (owner decisions 2026-11-30, contract
// dev-hub/contracts/gamegis-tiles.md «Заказ полных участков из редактора», client 1.9.0). Pure helpers; the screen is
// in constructor.js. Orders and the organizer's own names of areas live in the quest settings (no new rules).
// Tests: tests/order.test.mjs.

export const ORDER_APP = 'quest-game';
export const ORDER_LIMITS = Object.freeze({orders: 10, alias: 60});
export const ORDER_DONE = Object.freeze(['READY', 'REJECTED']);

/** Broker's estimate → what the organizer sees: 'auto' (built in minutes), 'owner' (Broker asks the owner), 'rejected'. */
export function verdictOf(estimate) {
  if (!estimate) return null;
  if (estimate.rejected) return {kind: 'rejected', codes: [estimate.rejected]};
  if (estimate.autoApproved) return {kind: 'auto', codes: []};
  return {kind: 'owner', codes: [...(estimate.needsOwner || [])]};
}

/** Leaflet bounds-like {getSouth()…} or {south, west, north, east} → bbox rounded to 6 digits; null if empty. */
export function bboxOf(b) {
  const v = typeof b?.getSouth === 'function' ? {south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast()} : b;
  const r = x => Math.round(x * 1e6) / 1e6;
  if (![v?.south, v?.west, v?.north, v?.east].every(Number.isFinite) || v.south >= v.north || v.west >= v.east) return null;
  return {south: r(v.south), west: r(v.west), north: r(v.north), east: r(v.east)};
}

/** «до этой даты данные не меняются»: empty, or a real date from tomorrow on. */
export function freezeOk(value, today = new Date()) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && value > today.toISOString().slice(0, 10);
}

export const sizeText = bytes => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`);

/** The order list of the quest after an order was sent or a status came back (newest first, at most 10). */
export function withOrder(orders, entry) {
  const list = (Array.isArray(orders) ? orders : []).filter(o => o.orderId !== entry.orderId);
  const old = (orders || []).find(o => o.orderId === entry.orderId) || {};
  return [{...old, ...entry}, ...list].slice(0, ORDER_LIMITS.orders);
}

/** The organizer's own name of an area (owner 2026-11-30: «Erfurt_2. Игра эльфов 12.07.27»), else Broker's id. */
export function areaLabel(area, aliases = {}) {
  const own = String(aliases?.[area?.id] || '').trim();
  return own ? `${own} (${area.id})` : area?.name || area?.id || '';
}

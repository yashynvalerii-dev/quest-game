// «🧪 Тестировщики» (D-110 first slice, owner 2026-12-31 / 2027-01-02): the organizer sees every tester's world — the
// newest field reports, and for one of them a map (the map / the satellite) with the points where they stand now
// (🚧 moved, with the tester's reason), what is on the tester's map, the current goal, the steps done, where he was
// last and his way. Read-only: moving points from the studio is the second slice. The list comes from testReports
// (firestore.rules: the organizer only); the layout — public/player/layout.js.
import {h} from './ui/h.js';
import {t} from './i18n.js';
import {record, errorData} from './diagnostics.js';
import {cleanReports} from './player/layout.js';
import {makeBasemap} from './map/basemaps.js';

const SEEN = 'qg.testers.seen';
/** How many reports changed since the organizer last opened the window (the button's counter). */
export function freshCount(list, seen) { return list.filter(r => r.updatedAt > (Number(seen) || 0)).length; }
/** A point's look: the goal, moved, on the tester's map, switched on, or resting. */
export function pointKind(z) { return z.goal ? 'goal' : z.moved ? 'moved' : z.shown && z.on ? 'shown' : z.on ? 'on' : 'off'; }
const COLORS = {goal: '#e8590c', moved: '#c92a2a', shown: '#2f9e44', on: '#1971c2', off: '#868e96'};

export async function testersCount(cloud, storage = globalThis.localStorage) {
  try { return freshCount(cleanReports(await cloud.listTestReports(30)), storage?.getItem(SEEN)); } catch { return 0; }
}

export function openTesters({cloud, leaflet, storage = globalThis.localStorage}) {
  let reports = [], L = null, map = null, layers = null, base = 'osm', baseLayer = null, all = false, current = null;
  const status = h('p', {class: 'muted', role: 'status'}, t('tst.loading'));
  const list = h('div', {class: 'tst-list', role: 'list'});
  const mapBox = h('div', {class: 'tst-map', 'aria-label': t('tst.map')});
  const info = h('div', {class: 'tst-info'});
  const baseBtn = h('button', {type: 'button', class: 'button', onclick: () => { base = base === 'osm' ? 'sat' : 'osm'; baseBtn.textContent = t(base === 'osm' ? 'tst.sat' : 'tst.osm'); setBase(); }}, t('tst.sat'));
  const allBtn = h('button', {type: 'button', class: 'button', 'aria-pressed': 'false', onclick: () => { all = !all; allBtn.setAttribute('aria-pressed', String(all)); allBtn.textContent = t(all ? 'tst.some' : 'tst.all'); draw(); }}, t('tst.all'));
  const when = ms => (ms ? new Date(ms).toLocaleString('ru-RU', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : '—');

  function paintList() {
    list.replaceChildren(...reports.map(r => h('button', {type: 'button', role: 'listitem', class: `tst-row${current?.id === r.id ? ' is-on' : ''}`, onclick: () => show(r)},
      h('b', {}, r.name || t('tst.noname')), ' · ', r.title, h('small', {}, ` · ${when(r.updatedAt)}`, r.of ? ` · ${t('tst.steps', r.done, r.of)}` : '', r.layout ? '' : ` · ${t('tst.nolayout')}`))));
  }
  function setBase() { if (!map) return; if (baseLayer) map.removeLayer(baseLayer); baseLayer = makeBasemap(L, base).addTo(map); }
  async function show(r) {
    current = r; paintList();
    if (!r.layout) { info.replaceChildren(h('p', {class: 'muted'}, t('tst.nolayout.long'))); return; }
    if (!L) {
      try { L = await leaflet(); } catch (error) { record('testers.map', errorData(error)); info.replaceChildren(h('p', {class: 'muted'}, t('tst.nomap'))); return; }
      map = L.map(mapBox, {zoomControl: true, maxZoom: 20}); setBase(); layers = L.layerGroup().addTo(map);
    }
    draw(); setTimeout(() => map.invalidateSize(), 50);
  }
  function draw() {
    const lay = current?.layout; if (!lay || !map) return;
    layers.clearLayers();
    const pts = [];
    const zones = lay.zones.filter(z => all || z.goal || z.moved || z.shown || z.in);
    for (const z of zones) {
      const k = pointKind(z);
      L.circle([z.lat, z.lon], {radius: z.r, color: COLORS[k], weight: z.goal ? 3 : 2, fillOpacity: k === 'off' ? 0.05 : 0.2}).addTo(layers)
        .bindTooltip(`${z.goal ? '🎯 ' : z.moved ? '🚧 ' : ''}${z.t}${z.moved ? ` — ${t('tst.moved', t(`tst.why.${['closed', 'danger'].includes(z.why) ? z.why : 'other'}`))}` : ''}`, {permanent: z.goal || Boolean(z.moved), direction: 'top'});
      pts.push([z.lat, z.lon]);
    }
    for (const c of lay.chars.filter(c => all || c.shown)) L.marker([c.lat, c.lon], {icon: L.divIcon({className: 'tst-char', html: c.icon, iconSize: [24, 24]})}).addTo(layers).bindTooltip(c.t);
    if (lay.trail?.length > 1) L.polyline(lay.trail, {color: '#f08c00', weight: 3, opacity: 0.8}).addTo(layers);
    if (lay.me) { L.circleMarker([lay.me.lat, lay.me.lon], {radius: 8, color: '#fff', weight: 3, fillColor: '#e8590c', fillOpacity: 1}).addTo(layers).bindTooltip(t('tst.me', when(lay.me.at)), {permanent: true, direction: 'right'}); pts.push([lay.me.lat, lay.me.lon]); }
    if (pts.length) map.fitBounds(pts, {padding: [30, 30], maxZoom: 18});
    const moved = lay.zones.filter(z => z.moved);
    info.replaceChildren(
      lay.goal ? h('p', {}, h('b', {}, '🎯 ', lay.goal.t), h('br'), lay.goal.text.replace(/\{hand:[^|}]+\|([^}]+)\}/g, '$1')) : null,
      ...lay.acts.map(a => h('p', {}, h('b', {}, a.t), ' — ', t(`tst.act.${a.state}`), a.steps.length ? ` · ${t('tst.steps', a.steps.filter(s => s.done === 'ok').length, a.steps.length)}` : '')),
      moved.length ? h('p', {}, t('tst.moved.list'), ' ', moved.map(z => `${z.t} (${t(`tst.why.${['closed', 'danger'].includes(z.why) ? z.why : 'other'}`)})`).join(', ')) : null,
      h('p', {class: 'tst-legend'}, ...['goal', 'moved', 'shown', 'on', 'off'].map(k => h('span', {style: `--c: ${COLORS[k]}`}, t(`tst.k.${k}`)))));
  }
  async function load() {
    try {
      reports = cleanReports(await cloud.listTestReports(30));
      status.textContent = reports.length ? t('tst.count', reports.length) : t('tst.empty');
      try { storage?.setItem(SEEN, String(Date.now())); } catch { /* private mode */ }
      paintList();
      if (reports[0]) show(reports[0]);
    } catch (error) {
      record('testers.load', errorData(error));
      status.textContent = t('tst.failed', error?.code || error?.message || 'error');
    }
  }
  const dialog = h('dialog', {class: 'imp tst'},
    h('h2', {}, t('tst.title')), h('p', {class: 'muted'}, t('tst.lead')), status, list,
    h('div', {class: 'tst-tools'}, baseBtn, allBtn), mapBox, info,
    h('div', {class: 'actions'}, h('button', {type: 'button', class: 'button', onclick: load}, t('tst.refresh')), h('button', {type: 'button', class: 'button', onclick: () => dialog.close()}, t('imp.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  load();
  return dialog;
}

// «📍 Собрать вокруг меня» (D-088 slice 1, owner 2026-12-31): the catalog's tester world laid out around the phone.
// GPS (≤ 30 m) → the light map of ~1 km around (OpenFreeMap, free) → the layout (world/around-me.js) → a short report →
// the usual import check saves it as the organizer's own quest. The position stays on the phone and in the organizer's
// own quest; nothing goes to Git, mail or the reports for AI (D-088).
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {openImport} from '../import.js';
import {record, errorData} from '../diagnostics.js';
import {createOfmLoader} from '../map/ofm.js';
import {createAreaSource} from '../map/areas.js';
import {aroundObjects} from './around-map.js';
import {layoutKordon, applyKordon, AROUND} from './around-me.js';

export const GPS_GOOD_M = 30;
const GPS_WAIT_MS = 25000;

/** The best fix within the wait: the first one ≤ 30 m, else the most precise one seen; null — none at all. */
export function bestFix(geo = globalThis.navigator?.geolocation, waitMs = GPS_WAIT_MS) {
  return new Promise(resolve => {
    if (!geo) { resolve(null); return; }
    let best = null, id = null;
    const done = () => { if (id !== null) geo.clearWatch(id); clearTimeout(timer); resolve(best); };
    const timer = setTimeout(done, waitMs);
    id = geo.watchPosition(p => {
      const fix = {lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy};
      if (!best || fix.accuracy < best.accuracy) best = fix;
      if (fix.accuracy <= GPS_GOOD_M) done();
    }, () => done(), {enableHighAccuracy: true, maximumAge: 0, timeout: waitMs});
  });
}

/** A box of r metres around the point. */
export function boxAround(c, r) {
  const dLat = r / 110540, dLon = r / (111320 * Math.cos(c.lat * Math.PI / 180));
  return {south: c.lat - dLat, north: c.lat + dLat, west: c.lon - dLon, east: c.lon + dLon};
}

export function openAroundMe({cloud, onSaved, templateText, item, geo, loader = createOfmLoader(), areas = createAreaSource()}) {
  const status = h('p', {role: 'status'}, t('around.gps'));
  const report = h('div', {class: 'around-report'});
  const actions = h('div', {class: 'actions'});
  let template = null, fix = null, objects = null, source = null, skip = false, seed = Math.floor(Math.random() * 1e9);
  const close = h('button', {type: 'button', class: 'button', onclick: () => dialog.close()}, t('imp.close'));

  function show(text, buttons = []) { status.textContent = text; actions.replaceChildren(...buttons, close); }
  function lay() {
    try { layOnce(); } catch (error) {
      record('around.lay', errorData(error));
      show(t('around.failed', error?.message || 'error'), [h('button', {type: 'button', class: 'button', onclick: () => start()}, t('around.again'))]);
    }
  }
  function layOnce() {
    const r = layoutKordon(objects, fix, seed);
    if (!r.ok) {
      report.replaceChildren();
      show(t(`around.fail.${r.reason}`), [h('button', {type: 'button', class: 'button', onclick: () => start()}, t('around.again'))]);
      return;
    }
    const rep = r.report;
    report.replaceChildren(
      h('p', {}, t('around.village', rep.villageM, rep.homes)),
      h('p', {}, t('around.work', t(`around.work.${['garages', 'industrial', 'parking', 'commercial', 'building', 'open'].includes(rep.work) ? rep.work : 'work'}`), rep.workM)),
      h('p', {class: 'muted'}, t('around.points', rep.points, AROUND.radiusM)),
      h('p', {class: 'muted'}, source?.source === 'broker' ? t('around.src.broker') : t('around.src.light', t(`around.why.${source?.why || 'other'}`))));
    const quest = applyKordon(template, r);
    show(t('around.ready'), [
      h('button', {type: 'button', class: 'button', onclick: () => { seed += 1; lay(); }}, t('around.other')),
      h('button', {type: 'button', class: 'button primary', onclick: () => {
        dialog.close();
        openImport({cloud, onSaved, text: JSON.stringify(quest), from: `📍 ${item.title}`});
      }}, t('around.save'))]);
  }
  async function start() {
    report.replaceChildren();
    show(t('around.gps'));
    try {
      template ??= JSON.parse(templateText);
      fix = await bestFix(geo);
      if (!fix) { show(t('around.no-gps'), [h('button', {type: 'button', class: 'button', onclick: () => start()}, t('around.again'))]); return; }
      if (fix.accuracy > GPS_GOOD_M * 2) { show(t('around.weak-gps', Math.round(fix.accuracy)), [h('button', {type: 'button', class: 'button', onclick: () => start()}, t('around.again'))]); return; }
      show(t('around.map'));
      skip = false;
      const noWait = h('button', {type: 'button', class: 'button', onclick: () => { skip = true; noWait.disabled = true; }}, t('around.nowait'));
      const got = await aroundObjects({box: boxAround(fix, AROUND.radiusM + 50), areas, light: loader, skipped: () => skip || !dialog.open,
        onStatus: (code, d = {}) => {
          if (code === 'broker-load') show(t('around.broker.load'));
          else if (code === 'broker-order') show(t('around.broker.order'), [noWait]);
          else if (code === 'broker-wait') show(t('around.broker.wait', Math.floor((d.waitedMs || 0) / 60000)), [noWait]);
          else if (code === 'light') show(t('around.light.load'));
        }});
      if (!dialog.open) return;
      objects = got.objects; source = got;
      lay();
    } catch (error) {
      record('around.start', errorData(error));
      show(t('around.failed', error?.message || 'error'), [h('button', {type: 'button', class: 'button', onclick: () => start()}, t('around.again'))]);
    }
  }
  const dialog = h('dialog', {class: 'imp around'},
    h('h2', {}, t('around.title', item.title)),
    h('p', {class: 'muted'}, t('around.lead')),
    status, report, actions);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  start();
  return dialog;
}

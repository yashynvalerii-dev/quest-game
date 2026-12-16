// Field report (D-051, owner 2026-12-12): what a real walk did, for the debrief after a playtest. Reused, not invented:
//  - the event journal of Radar Fox's DiagnosticService (typed events in order, the device: model, browser, abilities);
//  - Radar Fox's KML report (KML 2.2, the track and the events, opened in Google Earth; GPS gaps are not joined);
//  - the lab report (the player's state in the same lines: lab/report.js playerMarkdown; notes in words: lab/notes.js).
// Kept on the phone only. Exact coordinates: for the owner and the AI in chat, never in Git or dev-hub mail.
// Pure functions over a plain object (saved in localStorage by play.js); tests/fieldlog.test.mjs.
import {distanceM} from '../engine/v2.js';
import {zoneDistance, zoneRadius, byContour} from '../engine/arrival.js';
import {zoneOutline} from '../engine/shape.js';
import {buildLabReport, playerMarkdown} from '../lab/report.js';
import {noteWords} from '../lab/notes.js';

export const FIELD = Object.freeze({v: 1, maxEvents: 4000, trackEveryMs: 10000, trackMoveM: 15, gapMs: 30000, segmentGapMs: 60000,
  batteryEveryMs: 300000, flickerMs: 30000});
const ACC_BUCKETS = [5, 10, 20, 50]; // ≤ 5, ≤ 10, ≤ 20, ≤ 50, more

// Radar Fox deviceFromUserAgent (public/app.js, b0035): the phone model even where Chrome hides it («Android 10; K»).
export function deviceFromUserAgent(ua = '', high = {}) {
  ua = String(ua || '');
  const android = ua.match(/Android\s+([\d.]+)(?:;\s*([^;)]+?))?(?:\s+Build\/|[;)])/i);
  const uaModel = android?.[2]?.trim();
  const model = String(high?.model || '').trim() || (uaModel && uaModel !== 'K' ? uaModel : '') || (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : '');
  const browser = Array.isArray(high?.fullVersionList) ? high.fullVersionList.filter(b => !/Not.?A.?Brand/i.test(b.brand)).map(b => `${b.brand} ${b.version}`).slice(0, 2).join(', ')
    : (ua.match(/(Chrome|Firefox|Version)\/([\d.]+)/) || []).slice(1).join(' ');
  return {model: model || null, os: android ? `Android ${high?.platformVersion || android[1]}` : /iPhone|iPad/.test(ua) ? 'iOS' : null, browser: browser || null};
}

export function newFieldLog({questId = '', title = '', code = '', version = '', device = {}, at = Date.now()} = {}) {
  return {v: FIELD.v, questId, title, code, version, device, startedAt: at, seq: 0, events: [], track: [],
    gps: {n: 0, sum: 0, max: 0, buckets: [0, 0, 0, 0, 0], lastAt: null, walkedM: 0, last: null}};
}

/** One event: {seq, at, type, ...data}. The oldest go first when the journal is full (the start stays). */
export function addEvent(log, type, data = {}, at = Date.now()) {
  log.events.push({seq: ++log.seq, at, type, ...data});
  if (log.events.length > FIELD.maxEvents) log.events.splice(1, log.events.length - FIELD.maxEvents);
  return log;
}

/** A GPS fix: accuracy statistics for all of them, the track sampled (every 10 s or 15 m), a gap noted (no fix 30 s). */
export function gpsFix(log, fix, at = Date.now()) {
  const g = log.gps;
  if (g.lastAt !== null && at - g.lastAt >= FIELD.gapMs) {
    // the browser stops GPS while the screen is off — such a pause is not a GPS failure (field 15.12)
    const screenOff = log.events.some(e => e.type === 'hidden' && e.at >= g.lastAt && e.at <= at);
    addEvent(log, 'gps-gap', {sec: Math.round((at - g.lastAt) / 1000), ...(screenOff ? {screen: true} : {})}, at);
  }
  g.lastAt = at;
  const acc = Math.round(Number(fix.accuracy) || 0);
  g.n++; g.sum += acc; g.max = Math.max(g.max, acc);
  const bucket = ACC_BUCKETS.findIndex(b => acc <= b);
  g.buckets[bucket === -1 ? ACC_BUCKETS.length : bucket]++;
  const last = log.track.at(-1);
  if (!last || at - last.at >= FIELD.trackEveryMs || distanceM(last, fix) >= FIELD.trackMoveM) {
    if (last && at - last.at < FIELD.segmentGapMs) g.walkedM += distanceM(last, fix);
    log.track.push({at, lat: round6(fix.lat), lon: round6(fix.lon), acc});
  }
  g.last = {lat: fix.lat, lon: fix.lon, acc, at};
  return log;
}
const round6 = x => Math.round(x * 1e6) / 1e6;

/**
 * Developer mode (owner 2026-12-16): a virtual position goes to the track (marked dev) but not to the GPS statistics —
 * a walk at home must not pass for a field test. It also moves lastAt, so leaving the mode is not a «GPS gap».
 */
export function devFix(log, fix, at = Date.now()) {
  const g = log.gps;
  g.devN = (g.devN || 0) + 1;
  g.lastAt = at;
  const last = log.track.at(-1);
  if (!last || at - last.at >= FIELD.trackEveryMs || distanceM(last, fix) >= FIELD.trackMoveM) log.track.push({at, lat: round6(fix.lat), lon: round6(fix.lon), acc: 0, dev: true});
  return log;
}
/** The developer-mode periods [{from, to}] from the dev-on / dev-off events (an open one ends now). */
export function devPeriods(log, now = Date.now()) {
  const out = [];
  for (const e of log.events) {
    if (e.type === 'dev-on' && !(out.at(-1) && out.at(-1).to === null)) out.push({from: e.at, to: null});
    if (e.type === 'dev-off' && out.at(-1)?.to === null) out.at(-1).to = e.at;
  }
  if (out.at(-1)?.to === null) out.at(-1).to = now;
  return out;
}

/** Engine notes of one step into events: the words of the lab journal; zones get the distance and the GPS accuracy. */
export function engineNotes(log, quest, st, notes, fix, at = Date.now()) {
  for (const n of notes) {
    if (['sound', 'vibrate', 'log'].includes(n.type)) continue;
    const text = noteWords(quest, st, n);
    if (text === null) continue;
    const extra = {};
    if ((n.type === 'zone-in' || n.type === 'zone-out') && fix) {
      const z = (quest.zones || []).find(x => x.id === n.node);
      if (z?.place) Object.assign(extra, {zone: z.id, distM: Math.round(zoneDistance(z.place, fix) * 10) / 10, limitM: Math.round(zoneRadius(z.place) * 10) / 10});
    }
    addEvent(log, n.type === 'script-error' ? 'error' : 'game', {note: n.type, text, ...(fix ? {acc: Math.round(fix.accuracy), lat: round6(fix.lat), lon: round6(fix.lon)} : {}), ...extra}, at);
  }
  return log;
}

/**
 * D-079: the reading of the sensor in hand for the playtest — a sample when it changed, at most every 5 s (and the
 * first one at once), with the distance to the nearest sensed zone and the fix: the report and the KML show the signal
 * growing on the way. No fresh GPS is a sample too («нет GPS»).
 */
export const SENSOR_SAMPLE_MS = 5000;
/** Is a new sample due (changed, and 5 s since the last)? Shared with the lab journal. */
export const sensorDue = (last, r, at) => !last || (at - last.at >= SENSOR_SAMPLE_MS && (last.value !== r.value || last.item !== r.item));
export function sensorSample(log, r, fix, at = Date.now()) {
  if (!sensorDue(log.sensorLast, r, at)) return false;
  log.sensorLast = {at, value: r.value, item: r.item};
  addEvent(log, 'sensor', {item: r.item, title: r.title, label: r.label || '', value: r.value, near: r.near ?? null, ...(r.nearTitle ? {nearTitle: r.nearTitle} : {}), ...(Number.isFinite(r.distM) ? {distM: r.distM} : {}),
    ...(fix ? {acc: Math.round(fix.accuracy), lat: round6(fix.lat), lon: round6(fix.lon)} : {})}, at);
  return true;
}
export const sensorText = (e, quest) => {
  const z = e.near ? (quest?.zones || []).find(x => x.id === e.near) : null;
  return `📟 «${e.title}» ${e.label ? `${e.label} ` : ''}${e.value === null ? 'нет GPS' : `${e.value} %`}${e.near ? ` · до «${e.nearTitle ?? z?.title ?? e.near}» ${e.distM ?? '?'} м` : ''}`;
};

const hhmm = (at, tz = 'Europe/Berlin') => new Date(at).toLocaleTimeString('ru-RU', {timeZone: tz});
const mins = ms => `${Math.floor(ms / 60000)} мин ${Math.floor(ms / 1000) % 60} с`;

/** Zone visits: entries and exits in order, a «flicker» when the player came back in within 30 s of leaving. */
export function zoneVisits(log) {
  const out = {};
  for (const e of log.events) {
    if (e.note !== 'zone-in' && e.note !== 'zone-out') continue;
    const z = out[e.zone] ||= {ins: 0, outs: 0, flicker: 0, list: [], lastOut: null};
    if (e.note === 'zone-in') { z.ins++; if (z.lastOut !== null && e.at - z.lastOut < FIELD.flickerMs) z.flicker++; }
    else { z.outs++; z.lastOut = e.at; }
    z.list.push(e);
  }
  return out;
}

/** The report as Markdown: the walk, GPS, the connection and the battery, the zones, the journal, the player's state. */
export function fieldMarkdown(log, {quest, st, name = '', version = '', now = Date.now(), errors = []}) {
  const g = log.gps, ev = log.events;
  const count = type => ev.filter(e => e.type === type).length;
  const gaps = screen => ev.filter(e => e.type === 'gps-gap' && Boolean(e.screen) === screen);
  const pct = n => (g.n ? `${Math.round((n / g.n) * 100)} %` : '—');
  const bat = ev.filter(e => e.type === 'battery');
  const out = [`# Полевой отчёт: ${log.title || log.questId} (${log.questId})`, '',
    `Сайт ${version || log.version} · игра ${log.code || '—'} · прохождение ${st?.run || 'на игрока'} · отчёт v${log.v} · время — Берлин`,
    `Телефон: ${[log.device?.model, log.device?.os, log.device?.browser].filter(Boolean).join(' · ') || 'неизвестно'}`,
    `Соглашение игрока: ${log.agreement ? `${log.agreement.v}, принято ${new Date(log.agreement.at).toISOString()}` : '—'}`,
    `Начало ${new Date(log.startedAt).toISOString()} · снято ${new Date(now).toISOString()} · длится ${mins(now - log.startedAt)}`,
    ...(devPeriods(log, now).length ? [`🛠 **Режим разработчика** (виртуальная позиция, не полевой результат): ${devPeriods(log, now).map(p => `${hhmm(p.from)}–${hhmm(p.to)}`).join('; ')}; виртуальных отметок ${g.devN || 0}. GPS-статистика ниже — только по настоящим отметкам.`] : []), '',
    '## GPS', '',
    `- Отметок: ${g.n}; средняя точность ±${g.n ? Math.round(g.sum / g.n) : '—'} м, худшая ±${g.max} м`,
    `- Точность: ≤5 м ${pct(g.buckets[0])}, ≤10 м ${pct(g.buckets[1])}, ≤20 м ${pct(g.buckets[2])}, ≤50 м ${pct(g.buckets[3])}, хуже ${pct(g.buckets[4])}`,
    `- Пройдено по треку: ${Math.round(g.walkedM)} м; точек трека: ${log.track.length}`,
    `- Пропадания GPS (≥ 30 с) при включённом экране: ${gaps(false).length ? gaps(false).map(e => `${hhmm(e.at)} на ${e.sec} с`).join('; ') : 'нет'}`,
    `- Паузы GPS из-за выключенного экрана (браузер не ведёт GPS в фоне): ${gaps(true).length ? gaps(true).map(e => `${hhmm(e.at)} на ${e.sec} с`).join('; ') : 'нет'}`, '',
    '## Связь, экран, батарея', '',
    `- Без интернета: ${ev.filter(e => e.type === 'offline').map(e => hhmm(e.at)).join(', ') || 'не было'}; снова в сети: ${ev.filter(e => e.type === 'online').map(e => hhmm(e.at)).join(', ') || '—'}`,
    `- Экран гас / приложение свёрнуто: ${count('hidden')} раз`,
    `- Батарея: ${bat.length ? `${bat[0].level} % → ${bat.at(-1).level} %${bat.at(-1).charging ? ' (на зарядке)' : ''}` : 'нет данных (браузер не даёт)'}`, '',
    '## Зоны', ''];
  const visits = zoneVisits(log);
  const zones = quest.zones || [];
  if (!zones.length) out.push('- в квесте нет зон', '');
  for (const z of zones) {
    const v = visits[z.id];
    const kind = byContour(z.place) ? `по контуру, запас ${z.place.playerRadiusM} м` : `круг ${z.place?.radiusM} м + запас ${z.place?.playerRadiusM} м`;
    out.push(`- «${st?.zones?.[z.id]?.title ?? (z.title || z.id)}» (${z.id}, ${kind}): ${v ? `входов ${v.ins}, выходов ${v.outs}${v.flicker ? `, **мерцание ${v.flicker}** (вернулся быстрее 30 с)` : ''}` : 'не входил'}`);
    for (const e of v?.list || []) out.push(`  - ${hhmm(e.at)} ${e.note === 'zone-in' ? 'вошёл' : 'вышел'}: до ${byContour(z.place) ? 'контура' : 'центра'} ${e.distM} м (порог ${e.limitM} м), GPS ±${e.acc} м`);
  }
  out.push('', '## Журнал', '');
  // D-079: the sensor in hand — a summary (what the playtest checks: it grew on the way, 100 % inside)
  const sens = ev.filter(e => e.type === 'sensor');
  if (sens.length) {
    const vals = sens.map(e => e.value).filter(v => v !== null);
    out.push('## Прибор в руке', '', `- Показаний: ${sens.length}; сигнал от ${vals.length ? Math.min(...vals) : '—'} до ${vals.length ? Math.max(...vals) : '—'} %; без GPS: ${sens.length - vals.length}`,
      `- Взял в руку: ${ev.filter(e => e.note === 'hand' && /взял/.test(e.text || '')).length} раз; серых кнопок нажато: ${ev.filter(e => e.note === 'refused' && /серую/.test(e.text || '')).length}`, '');
  }
  const lines = ev.filter(e => e.type !== 'battery');
  out.push(...(lines.length ? lines.map(e => `- ${hhmm(e.at)} ${e.type === 'error' ? '❌ ' : ''}${e.type === 'sensor' ? sensorText(e, quest) : e.text || ({start: 'старт отчёта', 'gps-gap': e.screen ? `GPS не вёлся ${e.sec} с (экран был выключен)` : `нет GPS ${e.sec} с`, offline: 'нет интернета', online: 'снова в сети', hidden: 'экран погас / свёрнуто', visible: 'снова на экране', resume: 'игра продолжена после перезагрузки', 'dev-on': '🛠 режим разработчика включён (позиция виртуальная)', 'dev-off': '🛠 режим разработчика выключен (снова GPS)', restart: `🔄 игрок начал заново (дальше — новое прохождение${e.rev ? `, сценарий ${e.rev}` : ''})`, 'app-error': `ошибка страницы: ${e.message}`}[e.type] || e.type)}${e.acc !== undefined ? ` · ±${e.acc} м` : ''}`) : ['- пусто']), '');
  if (errors.length) out.push('## Ошибки приложения (связь, вход, сохранение)', '', ...errors.map(e => `- ${hhmm(Date.parse(e.at))} ${e.kind}: ${e.code || ''} ${e.message || ''}`.trim()), '');
  if (st) {
    const lab = buildLabReport({quest, players: [{id: 'me', name: name || 'игрок', state: st, online: true}], log: [], gpsMode: 'real', speed: 1, now, version});
    out.push('## Состояние игры сейчас', '', ...playerMarkdown(lab.players[0], {field: true}).slice(2));
  }
  out.push('## Код сценария', '', '```js', quest.script?.code || '', '```', '');
  return out.join('\n');
}

// --- KML (after Radar Fox gameKml: KML 2.2, no network links; GPS gaps are not joined) ---------------------------
const esc = s => String(s ?? '').replace(/[<>&'"]/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;'}[c]));
const coord = p => `${Number(p.lon).toFixed(7)},${Number(p.lat).toFixed(7)},0`;
const R = 6371008.8;
function destination(c, m, deg) {
  const b = deg * Math.PI / 180, d = m / R, la = c.lat * Math.PI / 180, lo = c.lon * Math.PI / 180;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return {lat: la2 * 180 / Math.PI, lon: lo2 * 180 / Math.PI};
}

export function fieldKml(log, quest) {
  const point = (name, p, style, text = '') => `<Placemark><name>${esc(name)}</name><description>${esc(text)}</description><styleUrl>#${style}</styleUrl><Point><coordinates>${coord(p)}</coordinates></Point></Placemark>`;
  const line = (name, pts, style) => `<Placemark><name>${esc(name)}</name><styleUrl>#${style}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${pts.map(coord).join(' ')}</coordinates></LineString></Placemark>`;
  const style = (id, color, width = 2, scale = 0.8) => `<Style id="${id}"><IconStyle><color>${color}</color><scale>${scale}</scale></IconStyle><LabelStyle><color>${color}</color><scale>${scale}</scale></LabelStyle><LineStyle><color>${color}</color><width>${width}</width></LineStyle></Style>`;
  const parts = [`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(log.title || log.questId)} — Quest Game</name>`,
    style('track', 'ff00ffff', 4), style('zone', 'ffb06f2a', 2), style('margin', 'aab06f2a', 1), style('in', 'ff44aa2f'), style('out', 'ff3399ff'), style('event', 'ffffaa55', 1, 0.65), style('error', 'ff3333ff', 2, 1)];
  parts.push('<Folder><name>Зоны</name>');
  for (const z of quest.zones || []) {
    const p = z.place;
    if (!p) continue;
    if (byContour(p) && p.shape.type === 'area') for (const ring of p.shape.rings) parts.push(line(z.title || z.id, ring.map(([lat, lon]) => ({lat, lon})), 'zone'));
    else if (byContour(p) && p.shape.type === 'line') parts.push(line(z.title || z.id, p.shape.path.map(([lat, lon]) => ({lat, lon})), 'zone'));
    // the GPS margin of a contour zone too (field test 13.12): the same outline the engine and the maps use
    if (byContour(p)) for (const ring of zoneOutline(p.shape, zoneRadius(p))) parts.push(line(`${z.title || z.id}: с запасом GPS`, ring.map(([lat, lon]) => ({lat, lon})), 'margin'));
    else if (Number.isFinite(p.lat)) {
      const ring = r => { const pts = Array.from({length: 48}, (_, i) => destination(p, r, i * 7.5)); pts.push(pts[0]); return pts; };
      parts.push(line(z.title || z.id, ring(p.radiusM), 'zone'), line(`${z.title || z.id}: с запасом GPS`, ring(zoneRadius(p)), 'margin'));
    }
  }
  parts.push('</Folder><Folder><name>Трек</name>');
  let seg = [];
  const flush = () => { if (seg.length >= 2) parts.push(line(`${new Date(seg[0].at).toLocaleTimeString('ru-RU', {timeZone: 'Europe/Berlin'})}–${new Date(seg.at(-1).at).toLocaleTimeString('ru-RU', {timeZone: 'Europe/Berlin'})}`, seg, 'track')); seg = []; };
  for (const p of log.track) { if (seg.length && p.at - seg.at(-1).at >= FIELD.segmentGapMs) flush(); seg.push(p); }
  flush();
  parts.push('</Folder><Folder><name>События</name>');
  for (const e of log.events) {
    if (!Number.isFinite(e.lat)) continue;
    const style = e.type === 'error' ? 'error' : e.note === 'zone-in' ? 'in' : e.note === 'zone-out' ? 'out' : 'event';
    parts.push(point(`${new Date(e.at).toLocaleTimeString('ru-RU', {timeZone: 'Europe/Berlin'})} ${e.type === 'sensor' ? sensorText(e, quest) : e.text || e.type}`, e, style, `GPS ±${e.acc} м${e.distM !== undefined && e.type !== 'sensor' ? `; до зоны ${e.distM} м, порог ${e.limitM} м` : ''}`));
  }
  parts.push('</Folder></Document></kml>');
  return parts.join('\n');
}

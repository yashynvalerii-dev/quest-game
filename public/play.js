// The player's page (stage 5a-2, owner 2026-12-06): #play/<CODE> on a real phone. Join a party by its code (a nickname
// and a team, anonymous account — as in Trip Group), then play: the engine runs on the phone (offline-first, the state is
// kept on the device), real GPS and compass; teammates and team pings come through Realtime Database. The shared world
// log (stage 5b) comes next — for now each player's world is his own, the team shares positions and pings.
import {h} from './ui/h.js';
import {t} from './i18n.js';
import {sharedCloud, PARTY_CODE_RE} from './cloud.js';
import {newGame, apply, viewOf, sensorReading} from './engine/game.js';
import {renderPlayerScreen} from './player/screen.js';
import {createPlayerMap} from './player/map.js';
import {invitesOf, badgeStep, EMPTY_BADGE, INVITE_VIBRATION, STRONG_VIBRATION, tapAction} from './player/invites.js';
import {hintStep, badgeBreath} from './player/hints.js';
import {startCompass, compassHeading, onHeading} from './ui/compass.js';
import {playSound, playUi, unlockOnTouch} from './ui/sounds.js';
import {accepted, accept, AGREEMENT_BOXES} from './agreements.js';
import {SENSOR_SOUND_FILES, sensorClickMs} from './engine/sounds.js';
import {beepMs} from './engine/nav.js';
import {PING_KINDS, PING_TTL_MS, PING_EVERY_MS, TEAMS, visibleMembers} from './party/team.js';
import {distanceM} from './engine/v2.js';
import {upgraded} from './quest/format.js';
import {record, errorData, entries as diagEntries} from './diagnostics.js';
import {createUploader, reportDoc, newReportId, REPORT_ID_RE} from './player/cloudreport.js';
import {layoutOf, layoutText} from './player/layout.js';
import {createDevWalker, DEV, devStartAt, gameCentre} from './player/devwalk.js';
import {FIELD, newFieldLog, addEvent, gpsFix, devFix, engineNotes, fieldMarkdown, fieldKml, deviceFromUserAgent, sensorSample} from './player/fieldlog.js';
import {APP} from './version.js';
import {updatePending, applyUpdate} from './offline/update.js';
import {newRun} from './player/run.js';
import {loadMapSettings} from './player/mapdata.js';
import {themeNow, frameTheme} from './player/theme.js';
import {skinOf, deviceOf} from './player/skin.js';
import {bootSplash} from './player/boot.js';
import {rememberGame} from './player/last-game.js';

const NICK = 'qg.nick';
const POS_EVERY_MS = 5000, POS_MOVE_M = 5, POS_BEAT_MS = 30000; // Trip Group: every 5 s while moving

export function playView(root, {leaflet, geoman = null}) {
  let code = null, cloud = null, meta = null, quest = null, me = null, st = null, fix = null, tab = 'now', badge = EMPTY_BADGE, hint = null, breath = null; // hint, breath: D-067 (null — a fresh screen: no glow for the save's dots)
  let live = {mem: {}, pos: {}, ping: {}, seen: {}}, stopWatch = null, watchId = null, timer = null, lastSent = null, lastPing = -Infinity, lastBeep = 0;
  let pmap = null;
  let mapAsk = null; // «Показать на карте»: the place to frame once the map is drawn
  let bootPending = false; // D-103: the device's start screen is owed on the first paint of a game
  // Developer mode (owner 2026-12-16, public/player/devwalk.js): the organizer walks a virtual figure at home in the
  // real player screens. Only for the organizer account; off by default and after «Начать заново»; marked in the report.
  let devAllowed = false, dev = null;
  const devPanel = h('div', {class: 'ph-dev', hidden: true});
  const handled = new Set();
  const phone = h('div', {class: 'phone'});
  // the «Карта» tab: the map, and under it the developer's panel as a block of its own — never over the map
  // (owner 2026-12-16, scenarist's letters): the map takes the rest of the height and is resized when the panel toggles
  const mapArea = h('div', {class: 'ph-map'});
  const mapHost = h('div', {class: 'ph-mapwrap'}, mapArea, devPanel);
  const key = () => `qg.play.${code}.${cloud?.uid?.() || ''}`;

  // --- the field report (D-051): the journal of this walk, on this phone only ----------------------------------------
  let field = null, fieldSaved = 0, batteryTimer = null;
  const fieldKey = () => `qg.field.${code}.${cloud?.uid?.() || ''}`;
  function fieldSave(force = false) {
    if (!field || (!force && Date.now() - fieldSaved < 10000)) return;
    fieldSaved = Date.now();
    try { localStorage.setItem(fieldKey(), JSON.stringify(field)); } catch { /* full or private: the journal stays in memory */ }
  }
  function fieldStart() {
    try { field = JSON.parse(localStorage.getItem(fieldKey()) || 'null'); } catch { field = null; }
    if (field?.v === FIELD.v && field.questId === quest.id) {
      addEvent(field, 'resume');
      if (!REPORT_ID_RE.test(field.id || '')) field.id = newReportId(); // a journal from before v1.0.0
    } else {
      field = newFieldLog({questId: quest.id, title: meta?.title || quest.title, code, version: verText(), device: deviceFromUserAgent(navigator.userAgent)});
      field.id = newReportId(); // D-089: the cloud copy's id, one per playthrough
      field.agreement = accepted('player'); // D-083: named in the report
      addEvent(field, 'start', {online: navigator.onLine, vibrate: typeof navigator.vibrate === 'function'});
      navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion', 'fullVersionList'])
        .then(v => { field.device = deviceFromUserAgent(navigator.userAgent, v); }).catch(() => {});
    }
    const battery = () => navigator.getBattery?.().then(b => { addEvent(field, 'battery', {level: Math.round(b.level * 100), charging: b.charging}); fieldSave(); }).catch(() => {});
    battery(); batteryTimer = setInterval(battery, FIELD.batteryEveryMs);
    fieldSave(true);
  }
  // D-089: the cloud copy of the report (public/player/cloudreport.js) — for players who ticked the test agreement
  const cloudReport = createUploader({
    put: (id, data) => cloud.saveTestReport(id, data),
    build: () => (field?.id ? {id: field.id, data: reportDoc(field, {md: fieldText(), kml: fieldKml(field, quest), name: me?.name, version: verText(),
      layout: (() => { try { return layoutText(layoutOf(quest, st, viewOf(quest, st), field.track || [])); } catch (e) { record('play.layout', errorData(e)); return ''; } })()})} : null),
    allowed: () => Boolean(accepted('player')) && Boolean(cloud?.uid?.()),
    online: () => navigator.onLine,
    onError: code => record('play.cloud-report', {code}),
  });
  const onOnline = () => { addEvent(field, 'online'); fieldSave(); cloudReport.flush(true); };
  const onOffline = () => { addEvent(field, 'offline'); fieldSave(); };
  const onVisibility = () => {
    syncWake(); if (!field) return;
    addEvent(field, document.hidden ? 'hidden' : 'visible'); fieldSave(document.hidden);
    if (document.hidden) cloudReport.flush(true); // the guide: flush when the game goes to the background
  };
  // D-063: keep the screen on during the game (the Screen Wake Lock standard of navigators; the gear switches it off).
  // The browser drops the lock when the page is hidden: it is asked again when the game is on the screen.
  let wake = null;
  async function syncWake() {
    const want = Boolean(st) && !document.hidden && (pmap?.settings ?? loadMapSettings()).wake;
    if (!want) { const w = wake; wake = null; try { await w?.release(); } catch { /* already gone */ } return; }
    if (wake && !wake.released) return;
    try { wake = await navigator.wakeLock?.request('screen') ?? null; } catch { wake = null; /* no permission or not supported */ }
  }
  const onPageError = e => { if (field) { addEvent(field, 'app-error', {message: String(e.message || e.reason || '').slice(0, 200)}); fieldSave(true); } };
  const fieldText = () => fieldMarkdown(field, {quest, st, name: me?.name, version: verText(), now: Date.now(),
    errors: diagEntries().filter(e => Date.parse(e.at) >= field.startedAt)});
  const fileName = ext => `quest-game-${code}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`;
  // D-070: «Начать заново» — a new playthrough (new run, new places, empty backpack) for the same name and team; the
  // field report goes on with a mark, so the past run is still in it. Only where the organizer allows it.
  // the site's version and the scenario's (owner 2026-12-14: a report must say which scenario was played)
  let publish = null;
  const verText = () => `${APP.version} ${APP.build}${publish ? ` · сценарий ${publish.rev}` : ''}`;
  async function restart() {
    if (!st || quest.settings?.restart === false) return;
    if (!confirm(t('play.restart.ask'))) return;
    // a new playthrough takes the version the organizer sent last (not the copy loaded when the page opened)
    const p = await cloud.party.read(code).catch(() => null);
    if (p?.quest) { quest = upgraded(p.quest); publish = p.publish; }
    // a report per playthrough (owner 2026-12-14: one report mixed several runs): the finished one is kept as «прошлое
    // прохождение» (downloadable from the diary), a new one starts — one session, one telemetry file
    if (field) {
      devStop(); // developer mode ends with the playthrough (owner 2026-12-16)
      addEvent(field, 'restart', {run: st.run || '', rev: publish?.rev || ''});
      cloudReport.flush(true); // the finished playthrough's last copy (the build runs now, with this journal)
      try { localStorage.setItem(`${fieldKey()}.prev`, JSON.stringify(field)); } catch { /* full: the past one is not kept */ }
      field = newFieldLog({questId: quest.id, title: meta?.title || quest.title, code, version: verText(), device: field.device});
      field.id = newReportId();
      field.agreement = accepted('player');
      addEvent(field, 'start', {online: navigator.onLine, after: st.run || ''});
      fieldSave(true);
    }
    handled.clear();
    st = newGame(quest, cloud.uid(), me, newRun());
    tab = 'now'; badge = EMPTY_BADGE; hint = {known: [], since: {}}; breath = null;
    dispatch({type: 'start'});
    if (updatePending()) applyUpdate(); // a safe point: the new playthrough is saved, the new version takes it on
  }
  const fieldTools = {
    /** Developer mode: null for players; for the organizer {on, toggle}. */
    get dev() { return devAllowed ? {on: Boolean(dev), toggle: () => { if (dev) devStop(); else if (!devStart()) record('play.dev', {why: 'no-start'}); paint(); }} : null; },
    /** D-089: {sentAt, error} of the cloud copy, or null when this player does not send one. */
    get cloud() { return accepted('player') ? cloudReport.status() : null; },
    get restart() { return quest?.settings?.restart === false ? null : restart; },
    copy: async () => { try { await navigator.clipboard.writeText(fieldText()); return true; } catch { return false; } },
    /** The report of the playthrough before «Начать заново» (one is kept), or null. */
    get previous() { try { return JSON.parse(localStorage.getItem(`${fieldKey()}.prev`) || 'null'); } catch { return null; } },
    download: (kind, which = 'now') => {
      const prev = which === 'prev' ? fieldTools.previous : null;
      if (which === 'prev' && !prev) return;
      const log = prev || field;
      const md = () => (prev ? fieldMarkdown(prev, {quest, st: null, name: me?.name, version: prev.version, now: prev.events.at(-1)?.at || Date.now()}) : fieldText());
      const [body, type] = kind === 'kml' ? [fieldKml(log, quest), 'application/vnd.google-earth.kml+xml'] : [md(), 'text/markdown'];
      const url = URL.createObjectURL(new Blob([body], {type: `${type};charset=utf-8`}));
      const a = h('a', {href: url, download: fileName(`${prev ? 'prev.' : ''}${kind === 'kml' ? 'kml' : 'md'}`)});
      document.body.append(a);
      try { a.click(); } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    },
  };

  function save() { try { localStorage.setItem(key(), JSON.stringify({st, me, handled: [...handled].slice(-300)})); } catch { /* private mode */ } }
  function load() { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch { return null; } }

  async function open(c) {
    stop();
    code = String(c || '').toUpperCase();
    root.textContent = '';
    if (!PARTY_CODE_RE.test(code)) { codeForm(); return; }
    root.append(h('p', {class: 'play-wait'}, t('play.party.loading')));
    try {
      cloud = await sharedCloud();
      await cloud.ensureUser();
      const p = await cloud.party.read(code);
      if (!p?.quest) { message(t('play.party.none', code)); return; }
      ({meta, quest, publish} = p);
      quest = upgraded(quest); // as it plays: zone references of task places resolved (D-042)
      const saved = load();
      if (saved?.me && saved.st) {
        me = saved.me; st = saved.st; for (const id of saved.handled || []) handled.add(id);
        if (meta.open) await cloud.party.join(code, me.name, me.team).catch(() => {}); // back in the list after a reload
        start(); return;
      }
      if (!meta.open) { message(t('play.party.closed')); return; }
      joinForm();
    } catch (error) {
      record('play.open', errorData(error));
      message(t('play.party.error', error?.code || error?.message || 'load'));
    }
  }

  function message(text) {
    root.textContent = '';
    root.append(h('div', {class: 'play-card'}, h('p', {}, text), h('a', {class: 'button', href: '#play'}, t('play.party.other'))));
  }
  function codeForm() {
    const input = h('input', {class: 'play-code', maxlength: '6', autocapitalize: 'characters', placeholder: 'ABC234', 'aria-label': t('play.party.code')});
    root.append(h('form', {class: 'play-card', onsubmit: e => { e.preventDefault(); location.hash = `#play/${input.value.trim().toUpperCase()}`; }},
      h('h1', {}, t('play.party.title')), h('label', {}, t('play.party.code'), input), h('button', {class: 'button primary', type: 'submit'}, t('play.party.go'))));
  }
  function joinForm() {
    root.textContent = '';
    let nick = ''; try { nick = localStorage.getItem(NICK) || ''; } catch { /* private */ }
    const name = h('input', {value: nick, maxlength: '24', required: true, 'aria-label': t('play.party.nick')});
    const teams = TEAMS.slice(0, Math.max(1, Math.min(4, Number(meta.teams) || 2)));
    const team = h('select', {'aria-label': t('play.party.team')}, teams.map(k => h('option', {value: k}, t('lab.team-n', k))));
    // D-083: the test stage's formal agreement — the boxes once per version on this phone
    const agreed = accepted('player');
    const boxes = agreed ? [] : AGREEMENT_BOXES.player.map(k => h('label', {class: 'play-agree'}, h('input', {type: 'checkbox', required: true}), ' ', t(`agree.player.${k}`)));
    root.append(h('form', {class: 'play-card', onsubmit: async e => {
      e.preventDefault();
      const n = name.value.trim();
      if (!n) return;
      try { localStorage.setItem(NICK, n); } catch { /* private */ }
      if (!agreed) accept('player');
      try {
        await cloud.party.join(code, n, team.value);
        me = {name: n, team: team.value};
        st = newGame(quest, cloud.uid(), me, newRun()); // the name and the team go into the game: playerName(), playerTeam(); D-053: a new playthrough
        dispatch({type: 'start'});
        start();
      } catch (error) { record('play.join', errorData(error)); message(t('play.party.error', error?.code || 'join')); }
    }}, h('h1', {}, meta.title || code), h('p', {}, t('play.party.hello')),
      h('label', {}, t('play.party.nick'), name), h('label', {}, t('play.party.team'), team),
      ...boxes, h('button', {class: 'button primary', type: 'submit'}, t('play.party.join'))));
  }

  // --- the game -------------------------------------------------------------------------------------------------
  function start() {
    rememberGame(globalThis.localStorage, {code, title: meta?.title || quest?.title}); // «Продолжить игру» on the start page
    root.textContent = '';
    bootPending = Boolean(deviceOf(quest)); // D-103: the device switches on once per entry
    root.append(h('div', {class: 'play'}, h('div', {class: 'phone-frame play-frame'}, phone)));
    unlockOnTouch(phone);
    phone.addEventListener('pointerdown', e => { if (e.target.closest?.('button, summary, .button')) playUi('press'); }, {capture: true});
    startCompass();
    onHeading(() => { if (!document.hidden) paint(); });
    fieldStart();
    window.addEventListener('online', onOnline); window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('error', onPageError); window.addEventListener('unhandledrejection', onPageError);
    stopWatch = cloud.party.watch(code, now => { live = now; teamEvents(); paint(); });
    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(p => {
        if (dev) return; // developer mode: the virtual figure is the position
        fix = {lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now()};
        if (field) gpsFix(field, fix);
        dispatch({type: 'gps', ...fix});
        sendPosition();
      }, error => record('play.gps', {code: error.code}), {enableHighAccuracy: true, maximumAge: 1000, timeout: 15000});
    }
    timer = setInterval(() => { if (dev) devStep(); else dispatch({type: 'tick'}, {quiet: true}); detector(); cloudReport.flush(); }, 1000);
    cloud.isOrganizer?.().then(ok => { devAllowed = Boolean(ok); if (devAllowed) devResume(); paint(); }).catch(() => {});
    sensorTimer = setInterval(sensorClicks, 100); // D-079: the sensor in hand clicks faster nearer
    paint();
    syncWake();
  }
  // --- developer mode -------------------------------------------------------------------------------------------
  const devSaveKey = () => DEV.key(code);
  function devSave() { try { localStorage.setItem(devSaveKey(), JSON.stringify({on: Boolean(dev), ...(dev ? dev.saved() : {})})); } catch { /* private mode */ } }
  function devStart(saved = null) {
    const startAt = saved?.pos || devStartAt(quest, fix); // far from the game area — in its middle
    if (!startAt) return false;
    dev = createDevWalker(startAt, saved);
    if (field) { addEvent(field, 'dev-on'); fieldSave(); }
    devSave(); devPaint(); devStep();
    return true;
  }
  function devStop() {
    if (!dev) return;
    dev = null; fix = null;
    if (field) { addEvent(field, 'dev-off'); fieldSave(); }
    devSave(); devPaint(); paint();
  }
  function devResume() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(devSaveKey()) || 'null'); } catch { /* none */ }
    if (saved?.on && !dev) devStart(saved);
  }
  function devStep() {
    fix = dev.step(1);
    if (field) devFix(field, fix);
    dispatch({type: 'gps', lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, at: fix.at});
    sendPosition();
    devSave(); devPaint();
  }
  function devPaint() {
    const was = devPanel.hidden;
    devPanel.hidden = !dev;
    if (was !== devPanel.hidden) requestAnimationFrame(() => pmap?.resize()); // the map gives up / takes back the panel's height
    if (!dev) return;
    const s = dev.state();
    const btn = (label, title, fn, cls = '') => h('button', {type: 'button', class: `button ${cls}`, title, 'aria-label': title, onclick: () => { fn(); devSave(); devPaint(); }}, label);
    // compact (scenarist's letter 2026-12-16): the buttons, the speed and the heading; the hints live in the handbook
    devPanel.replaceChildren(
      h('div', {class: 'ph-dev-row', role: 'toolbar', 'aria-label': t('play.dev.panel', Math.round(s.heading))},
        h('span', {class: 'ph-dev-head', title: t('play.dev.heading')}, `🛠 ${Math.round(s.heading)}°`),
        btn('⟳', t('play.dev.cw'), () => dev.turn(WALK_STEP)),
        btn(s.walking ? '■' : '▶', s.walking ? t('play.dev.stop') : t('play.dev.go'), () => dev.toggle(), 'primary'),
        btn('⟲', t('play.dev.ccw'), () => dev.turn(-WALK_STEP)),
        btn(`×${s.mult}`, t('play.dev.speed'), () => dev.cycleSpeed()),
        btn('🎯', t('play.dev.centre'), () => { const c = gameCentre(quest); if (c) { dev.moveTo(c); devStep(); pmap?.me?.(); } }),
        btn('✕', t('play.dev.off'), () => devStop())));
  }
  const WALK_STEP = 15;

  function stop() {
    stopWatch?.(); stopWatch = null;
    if (watchId !== null) navigator.geolocation?.clearWatch(watchId);
    watchId = null;
    clearInterval(timer); timer = null;
    clearInterval(sensorTimer); sensorTimer = null;
    wake?.release?.().catch(() => {}); wake = null;
    clearInterval(batteryTimer); batteryTimer = null;
    window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('error', onPageError); window.removeEventListener('unhandledrejection', onPageError);
    fieldSave(true);
  }

  function dispatch(event, {quiet = false} = {}) {
    if (!st) return;
    const r = apply(quest, st, {...event, at: Date.now()});
    st = r.state;
    if (field && r.notes.length) { engineNotes(field, quest, st, r.notes, fix); fieldSave(r.notes.some(n => ['finished', 'ended', 'script-error', 'minigame-ended'].includes(n.type))); }
    if (!quiet || r.notes.length) { sounds(r.notes); save(); paint(); }
  }
  function sounds(notes) {
    if (notes.some(n => n.type === 'vibrate')) try { navigator.vibrate?.([120, 60, 120]); } catch { /* not every browser */ }
    const own = notes.filter(n => n.type === 'sound').slice(0, 3);
    if (own.length) { for (const n of own) playSound(n.node); return; }
    const kinds = notes.map(n => n.type === 'item-got' ? 'got' : n.type === 'item-lost' ? 'lost' : n.type === 'popup' ? 'popup' : n.type === 'asked' ? 'ask'
      : n.type === 'refused' && !['not-inside', 'finished'].includes(n.reason) ? 'refused' : null).filter(Boolean);
    const pick = ['refused', 'got', 'popup', 'ask', 'lost'].find(k => kinds.includes(k));
    if (pick) playUi(pick);
  }
  // D-079: clicks of the sensor in hand — only while the game is on screen (foreground-only, D-078); the rate follows the
  // reading the engine gives (smoothstep of the distance), the same playSound as every interface sound
  let sensorTimer = null, lastClick = 0;
  function sensorClicks() {
    if (!st || document.visibilityState !== 'visible') return;
    const r = sensorReading(quest, st, Date.now()); // cheap: no whole view ten times a second
    if (field && r) sensorSample(field, r, fix);
    const ms = r ? sensorClickMs(r.value) : null;
    const file = r ? SENSOR_SOUND_FILES[r.sound] : null;
    if (!ms || !file) return;
    if (performance.now() - lastClick >= ms) { lastClick = performance.now(); playSound(file); }
  }
  function detector() {
    const nav = st ? viewOf(quest, st).nav : null;
    if (nav?.mode !== 'detector' || nav.distance === null) return;
    if (performance.now() - lastBeep >= beepMs(nav.distance)) { lastBeep = performance.now(); playUi('detector'); }
  }

  // --- the team through the cloud ---------------------------------------------------------------------------------
  function sendPosition() {
    if (!fix) return;
    const now = Date.now();
    const moved = !lastSent || distanceM(lastSent, fix) >= POS_MOVE_M;
    if (lastSent && (now - lastSent.t < POS_EVERY_MS || (!moved && now - lastSent.t < POS_BEAT_MS))) return;
    lastSent = {...fix, t: now};
    cloud.party.position(code, fix).catch(error => record('play.pos', errorData(error)));
  }
  function teamEvents() {
    const uid = cloud.uid();
    for (const [id, p] of Object.entries(live.ping || {})) {
      if (handled.has(id) || p.team !== me.team || Date.now() - p.t > PING_TTL_MS) continue;
      handled.add(id);
      const mine = p.by === uid;
      if (!mine) playUi('ping');
      dispatch({type: 'ping', kind: p.kind, by: live.mem?.[p.by]?.name || '?', mine});
    }
  }
  function teamView() {
    const uid = cloud.uid();
    const now = Date.now();
    const rules = viewOf(quest, st).party;
    const name = id => live.mem?.[id]?.name || '?';
    const pings = Object.entries(live.ping || {}).filter(([, p]) => p.team === me.team && now - p.t < PING_TTL_MS)
      .map(([id, p]) => { const seen = Object.keys(live.seen?.[id] || {});
        return {id, by: p.by, kind: p.kind, lat: p.lat, lon: p.lng, at: p.t, icon: PING_KINDS[p.kind], name: name(p.by), mine: p.by === uid,
          seenByMe: p.by === uid || seen.includes(uid), seenBy: seen.filter(x => x !== p.by).map(name)}; })
      .sort((a, b) => b.at - a.at);
    const members = Object.entries(live.mem || {}).map(([id, m]) => ({id, name: m.name, team: m.team, color: m.team === me.team ? '#2f9e44' : '#868e96',
      fix: live.pos?.[id] ? {lat: live.pos[id].lat, lon: live.pos[id].lng, at: live.pos[id].t} : null}));
    return {
      canPing: rules.pings, pings,
      members: visibleMembers(members, uid, rules.mates, now),
      onPing: kind => {
        if (!fix) return; // no GPS yet — nowhere to put it
        if (Date.now() - lastPing < PING_EVERY_MS) return;
        lastPing = Date.now();
        cloud.party.ping(code, {team: me.team, kind, lat: fix.lat, lon: fix.lon}).catch(error => record('play.ping', errorData(error)));
      },
      onSee: id => { cloud.party.see(code, id).catch(error => record('play.see', errorData(error))); },
      onUnping: id => { cloud.party.unping(code, id).catch(error => record('play.unping', errorData(error))); },
    };
  }

  // «Ко мне» / «Слои» in the screen's toolbar (owner 2026-12-11); the map is made when its tab opens
  const mapTools = {me: () => pmap?.me(), layers: () => { pmap?.toggleLayers(); paint(); }, following: () => pmap?.following() ?? true, layersOpen: () => pmap?.layersOpen() ?? false,
    fit: () => pmap?.fit(), buttons: () => pmap?.buttons() ?? {},
    marks: async () => { await pmap?.marks(); paint(); }, marksOpen: () => pmap?.marksOpen() ?? false, hasMarks: () => Boolean(geoman)};
  function paint() {
    if (!st) return;
    // night mode (owner 2026-12-22): the gear's choice; «Авто» — by the sun where the player is, else the phone's dark mode
    let prefersDark = false;
    try { prefersDark = matchMedia('(prefers-color-scheme: dark)').matches; } catch { /* no matchMedia */ }
    const theme = themeNow((pmap?.settings ?? loadMapSettings()).theme, {lat: fix?.lat, lon: fix?.lon, prefersDark});
    const frame = phone.parentElement;
    const ft = frameTheme(theme); // «Красная»: the black theme seen through the red filter
    if (frame && frame.dataset.theme !== ft.theme) frame.dataset.theme = ft.theme;
    if (frame && (frame.dataset.tint || '') !== ft.tint) { if (ft.tint) frame.dataset.tint = ft.tint; else delete frame.dataset.tint; }
    // D-101: the quest's skin (the scenarist's choice)
    if (frame && frame.dataset.skin !== skinOf(quest)) frame.dataset.skin = skinOf(quest);
    if (frame && bootPending) { bootPending = false; bootSplash(frame, deviceOf(quest), {online: navigator.onLine}); }
    const view = viewOf(quest, st);
    // «Показать на карте» from a dialogue (D-112): the map opens on the place, once
    if (view.mapAsk) { mapAsk = view.mapAsk; tab = 'map'; dispatch({type: 'map-ask-done'}); return; }
    // D-067: the tab the scenario points at is open now — its dot goes (the dispatch paints again)
    if (view.tabHints.includes(tab)) { dispatch({type: 'tab-seen', tab}); return; }
    const hs = hintStep(hint, view.tabHints, Date.now(), view.tabHintIds);
    hint = hs.state;
    const team = teamView();
    // D-055: the invitations — a counter on «Сейчас», one vibration of its own for each new one
    const inv = badgeStep(badge, invitesOf(view), tab === 'now');
    badge = inv.state;
    breath = badgeBreath(breath, inv.count, inv.added.length > 0, Date.now());
    const strong = inv.added.some(k => k.startsWith('ask:') && (view.asks || []).some(q => `ask:${q.id}` === k && q.emphasis === 'strong'));
    if (inv.added.length) try { navigator.vibrate?.(strong ? STRONG_VIBRATION : INVITE_VIBRATION); } catch { /* not every browser */ }
    renderPlayerScreen(phone, {view, diary: st.diary, scenarioRev: publish?.rev, device: deviceOf(quest), now: Date.now(), online: navigator.onLine, queued: 0, tab, onTab: k => { tab = k; paint(); },
      badges: {now: inv.count}, unseen: inv.state.unseen, hints: view.tabHints, hintStyles: view.tabHintStyles, glow: hs.glow, hintAge: hs.age,
      badgeAge: breath.since != null ? {now: Date.now() - breath.since} : {},
      onAction: ev => dispatch(ev), onRedraw: () => paint(), onShowOnMap: id => { mapAsk = id; tab = 'map'; paint(); }, mapHost: leaflet ? mapHost : null, heading: compassHeading(), team, mapTools, field: field ? fieldTools : null,
      onMapShown: async () => {
        if (!pmap) { const L = await leaflet(); pmap = createPlayerMap(L, mapArea, {objects: null, quest, onFollow: () => paint(), onSettings: () => { syncWake(); paint(); }, onOpenNow: sp => { const ev = tapAction(sp, viewOf(quest, st)); if (ev) { dispatch(ev); return; } tab = 'now'; paint(); }, marksTool: geoman, onMarks: () => paint(),
          onLongPress: p => { if (dev) { dev.moveTo(p); devSave(); devStep(); } }}); } // as in the lab: long press = teleport
        pmap.resize();
        pmap.update({view, state: st, gps: fix, dir: dev ? dev.state().heading : compassHeading() ?? 0, team});
        if (mapAsk) { pmap.show(mapAsk); mapAsk = null; }
      }});
    if (tab === 'map' && pmap) pmap.update({view, state: st, gps: fix, dir: dev ? dev.state().heading : compassHeading() ?? 0, team});
  }

  return {open, close: stop, get inGame() { return Boolean(st); }};
}

// Test lab (owner 2026-11-19): virtual players walk the real game area while the REAL engine plays the quest.
// Map (base picture + Broker objects + task zones + players) | players list | the selected player's phone,
// journal and a simple organizer console. Works for the built-in demo (#lab) and organizer quests (#lab/<id>).
// Nothing here touches real games: the lab keeps its own state in this browser (localStorage) and a local
// "server" that stores synced events once.
import {skinOf, deviceOf} from '../player/skin.js';
import {h} from '../ui/h.js';
import {cacheQuestEmoji, ASSET_CACHE} from '../ui/emoji.js';
import {playSound, playUi, unlockOnTouch, soundOn, setSoundOn, cacheSounds} from '../ui/sounds.js';
import {beepMs} from '../engine/nav.js';
import {newParty, addPing, seePing, unPing, pingsFor, visibleMembers, PING_KINDS, TEAMS} from '../party/team.js';
import {t, hasKey} from '../i18n.js';
import {nameOf as nameOfQ, noteWords, itemOf as itemOfQ} from './notes.js';
import {newRun} from '../player/run.js';
import {record, errorData} from '../diagnostics.js';
import {createAreaSource, BROKER_MIRRORS} from '../map/areas.js';
import {connectedIds, areaAt} from '../map/areaset.js';
import {openStore} from '../offline/db.js';
import {downloadArea, packRecord, packFits, sizeText, AREA_CACHE} from '../offline/pack.js';
import {createUpdateGuard} from '../offline/update.js';
import {APP} from '../version.js';
import {createObjectLayer, OBJECTS_MIN_ZOOM} from '../map/layer.js';
import {newGame, apply, viewOf, isPlaying, sensorReading} from '../engine/game.js';
import {sensorDue, sensorText} from '../player/fieldlog.js';
import {toV2, nodeOf} from '../engine/v2.js';
import {upgraded} from '../quest/format.js';
import {demoQuest} from '../engine/demo.js';
import {enqueue, flush, receive, createClock} from '../engine/sync.js';
import {WALK, toLocal, toLatLon, walk, obstaclesFromObjects, createGpsNoise, bearing} from '../engine/walker.js';
import {zoneRadius, byContour} from '../engine/arrival.js';
import {zonePieces, zoneOutline} from '../engine/shape.js';
import {renderPlayerScreen} from '../player/screen.js';
import {createPlayerMap} from '../player/map.js';
import {invitesOf, badgeStep, EMPTY_BADGE, tapAction} from '../player/invites.js';
import {hintStep, badgeBreath} from '../player/hints.js';
import {buildLabReport, reportMarkdown, objectProps} from './report.js';
import {displayVersion} from '../version.js';
import {SHARE_RE, newShareToken, shareUrl} from './share.js';
import {runLab} from '../engine/runner.js';

const SAVE_KEY = 'quest-game.lab.';
const COLORS = ['#e4572e', '#2e86ab', '#7cb518', '#9c4dcc', '#f2b544', '#17bebb', '#d1495b', '#5c6bc0'];
const MAX_PLAYERS = 8;
const SPEEDS = [1, 10, 60];
const POS_SYNC_MS = 30000; // positions go to the organizer every 30 s (economy, docs/SCENARIOS.md §5)
const LOG_MAX = 400;
const REPORT_EVERY_MS = 20000; // the run report goes to the cloud at most every 20 s (real time) while something changes

export function labView(root, {ensureCloud, getCloud = ensureCloud, leaflet, packs = openStore('packs'), areaSource = createAreaSource({packs}),
  storage = globalThis.localStorage, updates = createUpdateGuard()} = {}) {
  let L = null, map = null, quest = null, origin = null, obstacles = [], objects = null;
  let players = [], selected = null, server = [], log = [], gpsMode = 'ideal', timer = null, lastGame = 0, lastPaint = 0, lastSave = 0;
  let clock = createClock();
  let phoneTab = 'now';
  let sideSig = '';
  let lastTest = null; // the last test-file run (docs/LAB_RUN_FORMAT.md), goes into the report
  // Lost clicks (scenario department 2026-12-06): the lab redraws twice a second; a button rebuilt between pressing and
  // releasing never gets its «click». While a button is held, redraws wait; the one they owe comes right after.
  let pressing = 0, owedPaint = false;
  const PRESS_MAX_MS = 1500; // a press that never ends (the pointer left the window) stops holding redraws
  root.addEventListener('pointerdown', e => { if (e.target.closest?.('button, a, select, input, [role="tab"]')) pressing = performance.now(); }, true);
  const release = () => {
    if (!pressing) return;
    pressing = 0;
    setTimeout(() => { if (owedPaint && ui.players) { owedPaint = false; paint(true); } }, 0); // after the «click» itself
  };
  for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, release, true);
  let report = {dirty: false, cloud: undefined, last: 0, state: 'wait', at: null, busy: false};
  const noises = new Map();
  const markers = new Map();
  let zoneLayer = null;
  let pmap = null; // the player's map in the phone (Э2 step 3)
  let labMapAsk = null; // «Показать на карте» (D-112): framed once the phone's map is drawn
  // Э2 step 4: the game pack (quest + whole Broker area) the phone downloads before the game
  let pack = {state: 'none'}, areaEntry = null, packPaint = 0;
  const ui = {};

  const P = () => players.find(p => p.id === selected) || players[0] || null;

  // --- persistence (this browser only; a lab is a sandbox) --------------------------------------------------------
  function save() {
    try {
      storage?.setItem(SAVE_KEY + quest.id, JSON.stringify({v: 1, rev: questRev(), players, server: server.slice(-500), log: log.slice(-150),
        gameNow: clock.now(), speed: clock.speed, gpsMode, selected}));
    } catch {}
  }
  function load() {
    try { return JSON.parse(storage?.getItem(SAVE_KEY + quest.id) || 'null'); } catch { return null; }
  }
  const questRev = () => quest.nodes.map(n => `${n.id}:${n.revision ?? 1}`).join(',');

  // --- players -------------------------------------------------------------------------------------------------------
  function startPoint(i) {
    // «🚩 Старт игрока» of the studio (lab only, owner 2026-12-06): right there, players a few metres apart
    const flag = quest.settings?.labStart;
    if (Number.isFinite(flag?.lat) && Number.isFinite(flag?.lon)) return toLatLon(flag, {x: (i % 4) * 3, y: -Math.floor(i / 4) * 3});
    const first = nodeOf(quest, quest.activities?.find(a => a.start)?.start)?.place || quest.zones?.[0]?.place || quest.characters?.[0]?.place;
    const c = Number.isFinite(first?.lat) ? first : origin;
    return toLatLon(c, {x: -60 + i * 25, y: -140}); // a short walk south-west of the first place
  }

  function addPlayer() {
    if (players.length >= MAX_PLAYERS) return;
    const n = players.reduce((m, p) => Math.max(m, Number(p.id.slice(1)) || 0), 0) + 1;
    const p = {id: `p${n}`, name: t('lab.player-n', n), color: COLORS[(n - 1) % COLORS.length], pos: startPoint(players.length),
      heading: 0, mult: 1, walking: false, target: null, online: true, seed: n * 7919, state: newGame(quest, `p${n}`, {name: t('lab.player-n', n), team: 'A'}, newRun()),
      outbox: {}, sinceGps: 0, sincePos: 0, team: 'A'};
    players.push(p);
    selected = p.id;
    journal(p, t('lab.log.joined'));
    dispatch(p, {type: 'start'}); // Free Play (owner 2026-12-06): the world starts by itself — «когда игра началась»
    paint(true);
    save();
  }

  function resetPlayer(p) {
    Object.assign(p, {pos: startPoint(players.indexOf(p)), walking: false, target: null, state: newGame(quest, p.id, {name: p.name, team: p.team || 'A'}, newRun()), outbox: {},
      hint: {known: [], since: {}}, breath: null}); // D-067: a new game — its hints are new (they breathe)
    noises.delete(p.id);
    journal(p, t('lab.log.reset', p.state.run || '—'));
    dispatch(p, {type: 'start'});
    paint(true);
  }

  // --- the engine ------------------------------------------------------------------------------------------------------
  function dispatch(p, event, {sync = true} = {}) {
    const ev = {...event, at: clock.now()};
    const r = apply(quest, p.state, ev);
    p.state = r.state;
    for (const n of r.notes) noteToLog(p, n);
    // D-079: the sensor in hand in the journal too — by the game clock, as in the field report (≤ every 5 s, changed)
    const rd = sensorReading(quest, p.state, ev.at);
    if (rd && sensorDue(p.sensorLast, rd, ev.at)) { p.sensorLast = {at: ev.at, value: rd.value, item: rd.item}; journal(p, sensorText(rd, quest), 'sensor'); }
    soundsOf(p, r.notes);
    if (sync && !(ev.type === 'tick')) {
      p.outbox = enqueue(p.outbox, p.id, ev);
      trySync(p);
    }
    if (r.notes.length || sync) paint(true);
    if (sync) save(); // a reload right after an action must not lose it
    return r;
  }

  async function trySync(p) {
    if (!p.online || p.syncing || !p.outbox.items?.length) return;
    p.syncing = true;
    try {
      const before = p.outbox.items.length;
      p.outbox = await flush(p.outbox, async items => { const r = receive(server, items); server = r.store; return r.acked; });
      if (before > 3) journal(p, t('lab.log.synced', before));
    } finally { p.syncing = false; }
  }

  // a note in words — shared with the field report (lab/notes.js)
  const nameOf = id => nameOfQ(quest, id);
  const itemOf = id => itemOfQ(quest, id);
  function noteToLog(p, n) {
    const text = noteWords(quest, p.state, n);
    if (text !== null) journal(p, text, n.type);
  }

  function journal(p, text, kind = 'info') {
    report.dirty = true;
    if (kind === 'finished') setTimeout(() => sendReport(true), 0);
    log.push({at: clock.now(), player: p?.id ?? null, text, kind});
    if (log.length > LOG_MAX) log = log.slice(-LOG_MAX);
  }

  // --- game pack (Э2 step 4) -----------------------------------------------------------------------------------
  async function checkPack(area) {
    if (!area) { pack = {state: 'no-area'}; return; }
    areaEntry = await areaSource.entry?.(area.id).catch(() => null) ?? null;
    const record = await packs.get(quest.id).catch(() => null);
    const fits = areaEntry ? packFits(record, quest, areaEntry)
      : Boolean(record && record.area?.id === area.id && JSON.stringify(record.quest) === JSON.stringify(quest)); // offline: trust the pack
    if (fits) pack = {state: 'ready', size: sizeText(record.area.bytes)};
    else pack = {state: record ? 'changed' : 'none', size: sizeText(Number(areaEntry?.bytes))};
  }

  async function downloadPack() {
    if (pack.state === 'loading' || !areaEntry) {
      if (!areaEntry) { pack = {...pack, state: 'error', error: t('lab.pack.no-connection')}; paint(true); }
      return;
    }
    pack = {state: 'loading', done: 0, total: 0, doneText: '', totalText: ''};
    paint(true);
    try {
      const cache = await globalThis.caches?.open(AREA_CACHE);
      const r = await downloadArea(areaEntry, {mirrors: [...BROKER_MIRRORS], cache, onProgress: ({done, total}) => {
        Object.assign(pack, {done, total, doneText: sizeText(done), totalText: sizeText(total)});
        if (performance.now() - packPaint > 150) { packPaint = performance.now(); paint(true); }
      }});
      await packs.set(quest.id, packRecord(quest, areaEntry, r.bytes, APP.version));
      await cacheQuestEmoji(quest); // the quest's pictures go with the map: play without a connection
      await cacheSounds(ASSET_CACHE); // and the interface sounds (≈ 0.5 MB)
      pack = {state: 'ready', size: sizeText(r.bytes)};
      journal(null, t('lab.log.pack', sizeText(r.bytes)));
      pmap?.setObjects(objects);
    } catch (error) {
      record('lab.pack', errorData(error));
      pack = {state: 'error', error: error?.code || error?.message?.slice(0, 60) || 'unknown'};
    }
    paint(true);
  }

  // --- movement loop --------------------------------------------------------------------------------------------------
  // --- the party (stage 5a): teams, teammates on the map, pings; later the cloud (Realtime Database) holds it -----------
  let party = newParty();
  const teamOf = p => p.team || 'A';
  function ping(p, kind) {
    const at = p.fix || {lat: p.pos.lat, lon: p.pos.lon};
    const r = addPing(party, {by: p.id, team: teamOf(p), kind, lat: at.lat, lon: at.lon, now: clock.now()});
    if (r.error) { journal(p, t(`lab.ping.${r.error}`)); paint(true); return; }
    party = r.party;
    journal(p, t('lab.log.ping', {kind: t(`play.ping.${kind}`), team: teamOf(p)}));
    for (const q of players.filter(x => teamOf(x) === teamOf(p))) {
      if (q !== p && q === P()) playUi('ping');
      dispatch(q, {type: 'ping', kind, by: p.name, mine: q === p});
    }
    paint(true);
  }
  function teamView(p) {
    const now = clock.now();
    const rules = viewOf(quest, p.state).party;
    const name = id => players.find(x => x.id === id)?.name || id;
    return {
      canPing: rules.pings,
      pings: pingsFor(party, teamOf(p), now).map(x => ({...x, icon: PING_KINDS[x.kind], name: name(x.by), mine: x.by === p.id, seenByMe: x.seen.includes(p.id),
        seenBy: x.seen.filter(id => id !== x.by).map(name)})),
      members: visibleMembers(players.map(x => ({id: x.id, name: x.name, team: teamOf(x), color: x.color,
        fix: x.online ? {...(x.fix || {lat: x.pos.lat, lon: x.pos.lon}), at: now} : null})), p.id, rules.mates, now),
      onPing: kind => ping(p, kind),
      onSee: id => { party = seePing(party, id, p.id); paint(true); },
      onUnping: id => { party = unPing(party, id, p.id); paint(true); },
    };
  }

  // the detector (navigation, owner 2026-12-06): the phone shown in the lab beeps faster near the goal
  let lastBeep = 0;
  function detector() {
    const p = P();
    if (!p) return;
    const nav = viewOf(quest, p.state).nav;
    if (nav?.mode !== 'detector' || nav.distance === null) return;
    const gap = beepMs(nav.distance);
    if (performance.now() - lastBeep >= gap) { lastBeep = performance.now(); playUi('detector'); }
  }
  function tick() {
    detector();
    const now = clock.now();
    const dtS = Math.min(5, Math.max(0, (now - lastGame) / 1000));
    lastGame = now;
    for (const p of players) {
      if (p.target) {
        const here = toLocal(origin, p.pos), there = toLocal(origin, p.target);
        if (Math.hypot(there.x - here.x, there.y - here.y) < 1.5) { p.target = null; p.walking = false; control(p, 'lab.log.reached'); }
        else p.heading = bearing(here, there);
      }
      if (p.walking) {
        const speed = WALK.speedKmh / 3.6 * WALK.multipliers[p.mult];
        const from = toLocal(origin, p.pos);
        const r = walk(from, p.heading, speed, dtS, obstacles);
        p.pos = toLatLon(origin, r.pos);
        p.stats = {...(p.stats || {}), walkedM: (p.stats?.walkedM || 0) + Math.hypot(r.pos.x - from.x, r.pos.y - from.y)};
        if (r.blocked) p.stats.blocked = (p.stats.blocked || 0) + (p.wasBlocked ? 0 : 1);
        if (r.blocked && !p.wasBlocked) control(p, 'lab.log.blocked-by', {what: t(r.obstacle === 'water' ? 'lab.log.water' : 'lab.log.building')});
        p.wasBlocked = r.blocked;
        if (r.blocked && p.target) { p.target = null; p.walking = false; }
      }
      p.sinceGps += dtS * 1000;
      p.sincePos += dtS * 1000;
      if (p.sinceGps >= WALK.sampleMs) {
        p.sinceGps = 0;
        let fix = {lat: p.pos.lat, lon: p.pos.lon, accuracy: 3};
        if (gpsMode === 'real') {
          if (!noises.has(p.id)) noises.set(p.id, createGpsNoise({seed: p.seed}));
          const e = noises.get(p.id).next(1);
          fix = {...toLatLon(p.pos, {x: e.ex, y: e.ey}), accuracy: e.accuracy};
        }
        p.fix = fix;
        if (isPlaying(p.state)) { // a finished activity is a result, not the end of the world
          const sendPos = p.sincePos >= POS_SYNC_MS;
          if (sendPos) p.sincePos = 0;
          dispatch(p, {type: 'gps', ...fix}, {sync: sendPos});
          dispatch(p, {type: 'tick'}, {sync: false});
        }
      }
    }
    moveMarkers();
    updates.set(players.some(p => isPlaying(p.state))); // a new app version waits for the game's end
    const real = performance.now();
    if (real - lastPaint > 500) paint();
    if (real - lastSave > 2000) { lastSave = real; save(); }
    if (report.dirty && real - report.last > REPORT_EVERY_MS) sendReport();
  }

  // the last «▶ Играть» report of this quest in this tab (the studio keeps it in sessionStorage) — for the tracker
  const lastBuild = () => { try { return JSON.parse(sessionStorage.getItem(`qg.build.${quest.id}`) || 'null'); } catch { return null; } };

  const lastBuilds = () => { try { return JSON.parse(localStorage.getItem(`qg.builds.${quest.id}`) || '[]'); } catch { return []; } };
  const fullReport = () => buildLabReport({quest, players, log, gpsMode, speed: clock.speed, now: clock.now(), tests: lastTest,
    build: lastBuild(), builds: lastBuilds(), version: displayVersion});
  // One secret id per browser of the organizer: the scenarist reads the reports by it (never lists, never writes).
  function shareToken() {
    try {
      let tk = localStorage.getItem('qg.shareToken');
      if (!SHARE_RE.test(tk || '')) { tk = newShareToken(); localStorage.setItem('qg.shareToken', tk); }
      return tk;
    } catch { return null; }
  }
  // the backup path (owner 2026-12-05): the full report as a file to pass on by hand
  function downloadReport() {
    const text = reportMarkdown(fullReport());
    const url = URL.createObjectURL(new Blob([text], {type: 'text/markdown'}));
    const a = h('a', {href: url, download: `lab-${quest.id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`});
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copyShareLink() {
    const tk = shareToken();
    if (!tk) return;
    sendReport(true);
    const text = t('lab.share.text', shareUrl(tk), shareUrl(tk, quest.id));
    try { await navigator.clipboard.writeText(text); } catch { /* shown below anyway */ }
    report.shareShown = text;
    paintSide();
  }

  // The run report for the developer (no coordinates): needs the organizer's sign-in; otherwise the lab just works.
  async function sendReport(force = false) {
    if (report.busy || (!report.dirty && !force) || !quest) return;
    report.busy = true;
    report.last = performance.now();
    try {
      if (report.cloud === undefined) { try { report.cloud = (await getCloud?.()) || null; } catch { report.cloud = null; } }
      if (!report.cloud?.saveLabRun) { report.state = 'off'; return; }
      report.dirty = false;
      const full = fullReport();
      await report.cloud.saveLabRun(quest.id, quest.title, full);
      // the scenarist's read-only link (owner 2026-12-05): the same report as text, under a secret id
      if (report.cloud.saveShared) await report.cloud.saveShared(shareToken(), quest.id, quest.title, reportMarkdown(full)).catch(error => record('lab.share', errorData(error)));
      report.state = 'ok';
      report.at = Date.now();
    } catch (error) {
      report.dirty = true;
      report.state = 'error';
      record('lab.report', errorData(error));
    } finally { report.busy = false; }
  }

  // --- map -----------------------------------------------------------------------------------------------------------
  async function startMap() {
    L = await leaflet();
    map = L.map(ui.map, {zoomControl: true, maxZoom: 20});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
    const layer = createObjectLayer(L, map, {interactive: false});
    if (objects) { layer.setObjects(objects); layer.setOverlay(true); layer.setVisible(true); }
    zoneLayer = L.layerGroup().addTo(map);
    const places = quest.nodes.filter(n => Number.isFinite(n.place?.lat)).map(n => [n.place.lat, n.place.lon]);
    const pts = [...places, ...players.map(p => [p.pos.lat, p.pos.lon])];
    if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2), {maxZoom: 17}); else map.setView([origin.lat, origin.lon], 16);
    map.on('click', e => {
      const p = P(); if (!p) return;
      p.target = {lat: e.latlng.lat, lon: e.latlng.lng}; p.walking = true;
      control(p, 'lab.log.go', {m: metresBetween(p.pos, p.target)});
      paint(true);
    });
    map.on('contextmenu', e => { const p = P(); if (!p) return; teleport(p, {lat: e.latlng.lat, lon: e.latlng.lng}); });
    map.on('zoomend', () => paintZones());
    paintZones();
    setTimeout(() => map.invalidateSize(), 0);
  }

  // Controls go to the journal too (owner 2026-11-19: the developer sees what was done in a run) — as distances
  // and directions, never as coordinates.
  const metresBetween = (a, b) => { const x = toLocal(origin, a), y = toLocal(origin, b); return Math.round(Math.hypot(y.x - x.x, y.y - x.y)); };
  function toTask(p) {
    const id = Object.keys(p.state.active).find(k => Number.isFinite(nodeOf(quest, k)?.place?.lat));
    const n = id && nodeOf(quest, id);
    return n ? t('lab.log.to-task', {title: n.title || n.id, m: metresBetween(p.pos, n.place)}) : '';
  }
  function control(p, key, params = {}) { const tt = toTask(p); journal(p, `${t(key, params)}${tt ? ` · ${tt}` : ''}`, 'ctl'); }

  function teleport(p, pos, how = 'click') {
    const m = metresBetween(p.pos, pos);
    p.pos = pos; p.target = null; p.walking = false;
    p.stats = {...(p.stats || {}), teleports: (p.stats?.teleports || 0) + 1};
    control(p, how === 'drag' ? 'lab.log.teleport-drag' : 'lab.log.teleport', {m});
    paint(true);
  }

  function playerIcon(p) {
    const sel = p.id === selected;
    return L.divIcon({className: '', iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div class="lab-me${sel ? ' is-sel' : ''}" style="--c:${p.color}"><i style="transform:rotate(${Math.round(p.heading)}deg)"></i><b>${p.id.slice(1)}</b></div>`});
  }

  function moveMarkers() {
    if (!map) return;
    for (const p of players) {
      let m = markers.get(p.id);
      if (!m) {
        m = L.marker([p.pos.lat, p.pos.lon], {draggable: true, icon: playerIcon(p), zIndexOffset: 1000, keyboard: false});
        m.on('click', () => { selected = p.id; paint(true); });
        m.on('dragstart', () => { m._qgDragging = true; selected = p.id; });
        m.on('dragend', () => { m._qgDragging = false; const ll = m.getLatLng(); teleport(p, {lat: ll.lat, lon: ll.lng}, 'drag'); });
        m.addTo(map);
        markers.set(p.id, m);
      }
      if (m._qgDragging) continue; // the mouse holds the figure: the loop must not pull it back
      m.setLatLng([p.pos.lat, p.pos.lon]);
      const key = `${Math.round(p.heading)}|${p.id === selected}`;
      if (m._qgKey !== key) { m.setIcon(playerIcon(p)); m._qgKey = key; }
    }
    for (const [id, m] of markers) if (!players.some(p => p.id === id)) { m.remove(); markers.delete(id); }
  }

  function paintZones() {
    if (!zoneLayer) return;
    zoneLayer.clearLayers();
    const p = P();
    for (const n of quest.nodes) {
      if (n.type !== 'task' || !Number.isFinite(n.place?.lat)) continue;
      const active = Boolean(p?.state.active[n.id]);
      const done = Boolean(p?.state.done[n.id]);
      const color = done ? '#2f9e44' : active ? '#e67700' : '#6c757d';
      if (byContour(n.place)) {
        // Э2: the object's outline + the zone that counts (object + GPS margin), the same geometry as the engine.
        const sh = n.place.shape;
        const outline = sh.type === 'area' ? L.polygon(sh.rings, {fillOpacity: active ? 0.2 : 0.06}) : L.polyline(sh.path, {});
        outline.setStyle({color, weight: active ? 3 : 1.5, interactive: false});
        outline.addTo(zoneLayer);
        L.polygon(zonePieces(sh, zoneRadius(n.place)), {stroke: false, fillColor: color, fillOpacity: 0.08, fillRule: 'nonzero', interactive: false}).addTo(zoneLayer);
        L.polyline(zoneOutline(sh, zoneRadius(n.place)), {color, weight: 1.5, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      } else {
        L.circle([n.place.lat, n.place.lon], {radius: n.place.radiusM || 0, color, weight: active ? 3 : 1.5, fillOpacity: active ? 0.2 : 0.06,
          interactive: false}).addTo(zoneLayer);
        L.circle([n.place.lat, n.place.lon], {radius: zoneRadius(n.place), color, weight: 1.5, fill: false, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      }
      if (map.getZoom() >= 15) {
        L.marker([n.place.lat, n.place.lon], {interactive: false, keyboard: false,
          icon: L.divIcon({className: 'lab-zone-label', html: `<span style="--c:${color}">${escapeHtml(n.title || n.id)}</span>`, iconSize: [140, 18], iconAnchor: [70, -6]})}).addTo(zoneLayer);
      }
    }
    // K3 zones of the quest (all of them — the lab is the organizer's view): blue, solid while this player is inside
    for (const z of quest.zones || []) {
      const inside = Boolean(p?.state.zones?.[z.id]?.inside);
      const zp = z.place;
      const style = {color: '#2a6fb0', weight: inside ? 3 : 1.5, fillColor: '#5b9bd5', fillOpacity: inside ? 0.22 : 0.06, dashArray: inside ? null : '6 4', interactive: false};
      // the zone itself + the GPS margin the engine adds (dotted) — the same geometry as the studio and the engine
      if (byContour(zp)) {
        (zp.shape.type === 'area' ? L.polygon(zp.shape.rings, style) : L.polyline(zp.shape.path, {...style, weight: style.weight + 3})).addTo(zoneLayer);
        L.polyline(zoneOutline(zp.shape, zoneRadius(zp)), {color: '#2a6fb0', weight: 1.5, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      } else {
        L.circle([zp.lat, zp.lon], {...style, radius: zp.radiusM}).addTo(zoneLayer);
        L.circle([zp.lat, zp.lon], {radius: zoneRadius(zp), color: '#2a6fb0', weight: 1.5, fill: false, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      }
      if (map.getZoom() >= 15) {
        L.marker([zp.lat, zp.lon], {interactive: false, keyboard: false,
          icon: L.divIcon({className: 'lab-zone-label', html: `<span style="--c:#2a6fb0">◎ ${escapeHtml(z.title || z.id)}</span>`, iconSize: [140, 18], iconAnchor: [70, -6]})}).addTo(zoneLayer);
      }
    }
    // K4 characters last: drawn over the zones they stand in
    // (the organizer's view: all, the hidden ones faint), at their current place for this player
    for (const c of quest.characters || []) {
      const st = p?.state;
      const cp = st?.chars?.[c.id]?.place || c.place;
      if (!Number.isFinite(cp?.lat)) continue;
      const shown = st?.chars?.[c.id]?.shown ?? (c.visible !== false);
      const inside = Boolean(st?.chars?.[c.id]?.inside);
      const cstyle = {color: '#a61e4d', weight: inside ? 3 : 1.5, fillColor: '#e64980', fillOpacity: shown ? 0.12 : 0.03, dashArray: shown ? null : '3 5', interactive: false};
      // the place itself + the GPS margin (dotted), by a contour too — the same geometry as the studio and the engine
      if (byContour(cp)) {
        (cp.shape.type === 'area' ? L.polygon(cp.shape.rings, cstyle) : L.polyline(cp.shape.path, {...cstyle, weight: cstyle.weight + 2})).addTo(zoneLayer);
        L.polyline(zoneOutline(cp.shape, zoneRadius(cp)), {color: '#a61e4d', weight: 1.5, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      } else {
        L.circle([cp.lat, cp.lon], {...cstyle, radius: cp.radiusM || 20}).addTo(zoneLayer);
        L.circle([cp.lat, cp.lon], {radius: zoneRadius(cp), color: '#a61e4d', weight: 1.5, fill: false, dashArray: '4 6', interactive: false}).addTo(zoneLayer);
      }
      // the figure itself, like the phone's map: an emoji badge on top of every zone, the name under it
      // (a label at the zone's anchor was hidden under the zone label when moveTo() put the character into a zone)
      L.marker([cp.lat, cp.lon], {interactive: false, keyboard: false, zIndexOffset: 500,
        icon: L.divIcon({className: 'lab-char', iconSize: [140, 46], iconAnchor: [70, 14],
          html: `<b class="${shown ? '' : 'is-hidden'}">${escapeHtml(c.icon || '🧑')}</b><span>${escapeHtml(c.title || c.id)}</span>`})}).addTo(zoneLayer);
    }
  }

  // --- screen ----------------------------------------------------------------------------------------------------------
  function build() {
    root.textContent = '';
    ui.map = h('div', {class: 'lab-map'});
    ui.players = h('ol', {class: 'lab-players'});
    ui.controls = h('div', {class: 'lab-controls'});
    ui.phone = h('div', {class: 'phone'});
    ui.mapHost = h('div', {class: 'ph-map'});
    ui.side = h('div', {class: 'lab-side'});
    ui.time = h('div', {class: 'lab-time'});
    root.append(
      h('header', {class: 'ed-bar'},
        h('a', {class: 'ed-back', href: '#organizer'}, t('ed.back')),
        h('b', {class: 'lab-title'}, t('lab.title', quest.title || '')),
        ui.time),
      h('div', {class: 'lab-body'},
        h('nav', {class: 'lab-left'},
          h('h2', {}, t('lab.players')), ui.players,
          h('button', {type: 'button', class: 'ed-add', onclick: addPlayer}, t('lab.add-player')),
          h('p', {class: 'ed-note'}, t('lab.how'))),
        h('section', {class: 'lab-center'}, ui.map, ui.controls),
        h('aside', {class: 'lab-right'}, h('div', {class: 'phone-frame', 'data-skin': skinOf(quest)}, ui.phone), soundToggle(), motionNote(), ui.side, testsPanel())));
    // interface sounds (owner 2026-12-06): a press on the phone clicks; the first touch allows sound at all
    unlockOnTouch(ui.phone);
    ui.phone.addEventListener('pointerdown', e => { if (e.target.closest?.('button, summary, .button')) playUi('press'); }, {capture: true});
  }
  // D-067 (owner 2026-12-13): the system or the browser asks for less motion → the phone's marks stand still; say so
  // here, so a still dot is not taken for a bug. Shown only in that mode, follows the setting live.
  function motionNote() {
    const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const note = h('p', {class: 'lab-motion-note', role: 'status'}, t('lab.reduced-motion'));
    const sync = () => { note.hidden = !mq?.matches; };
    sync();
    mq?.addEventListener?.('change', sync);
    return note;
  }
  function soundToggle() {
    const b = h('button', {type: 'button', class: 'button lab-sound', onclick: () => { setSoundOn(!soundOn()); b.textContent = t(soundOn() ? 'lab.sound.on' : 'lab.sound.off'); }},
      t(soundOn() ? 'lab.sound.on' : 'lab.sound.off'));
    return b;
  }
  // the phone shown in the lab sounds like a real one: the scenario's sounds, else the interface's own feedback
  function soundsOf(p, notes) {
    if (p !== P() || !notes.length) return;
    if (notes.some(n => n.type === 'vibrate')) try { navigator.vibrate?.([120, 60, 120]); } catch { /* not every browser */ }
    const own = notes.filter(n => n.type === 'sound').slice(0, 3);
    if (own.length) { for (const n of own) playSound(n.node); return; }
    const kinds = notes.map(n => n.type === 'item-got' ? 'got' : n.type === 'item-lost' ? 'lost' : n.type === 'popup' ? 'popup' : n.type === 'asked' ? 'ask'
      : n.type === 'refused' && !['not-inside', 'finished'].includes(n.reason) ? 'refused' : null).filter(Boolean);
    const pick = ["refused", "got", "popup", "ask", "lost"].find(k => kinds.includes(k));
    if (pick) playUi(pick);
  }

  function paint(force = false) {
    if (!ui.players) return;
    if (pressing && performance.now() - pressing < PRESS_MAX_MS) { owedPaint = true; return; }
    lastPaint = performance.now();
    const now = clock.now();
    // time
    ui.time.textContent = '';
    ui.time.append(
      h('span', {}, new Date(now).toLocaleString('ru-RU', {weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit'})),
      ...SPEEDS.map(s => h('button', {type: 'button', class: clock.speed === s ? 'is-on' : '', onclick: () => { clock.setSpeed(s); journal(null, t('lab.log.time', s), 'ctl'); paint(true); }}, `×${s}`)),
      h('button', {type: 'button', onclick: () => { clock.skip(5 * 60000); journal(null, t('lab.log.skip')); paint(true); }}, t('lab.skip')),
      h('small', {class: `lab-report r-${report.state}`, title: t('lab.report.hint')},
        report.state === 'ok' ? t('lab.report.ok', new Date(report.at).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'}))
          : t(`lab.report.${report.state}`)));
    // players
    ui.players.textContent = '';
    for (const p of players) {
      const v = viewOf(quest, p.state);
      const doing = v.items.map(i => i.title).filter(Boolean).join(', ') || (v.started ? t('lab.waiting') : t('lab.not-started'));
      const now1 = v.ended ? t('lab.ended') : v.finished ? `${doing} · ${t('lab.finished')}` : doing;
      const queued = p.outbox.items?.length || 0;
      ui.players.append(h('li', {class: p.id === selected ? 'is-sel' : ''},
        h('button', {type: 'button', onclick: () => { selected = p.id; paint(true); }},
          h('i', {class: 'lab-dot', style: {background: p.color}}),
          h('span', {}, h('b', {}, p.name, ' ', h('small', {class: 'lab-team'}, t('lab.team-short', p.team || 'A'))), h('small', {}, now1)),
          h('small', {class: 'lab-pts'}, v.points ?? ''),
          !p.online ? h('small', {class: 'lab-off'}, t('lab.offline-n', queued)) : null)));
    }
    if (force) { paintControls(); paintZones(); }
    paintPhone();
    const sig = `${log.length}|${server.length}|${selected}|${players.length}|${players.map(x => x.state.startedAt ? 1 : 0).join('')}`;
    if (force || sig !== sideSig) { sideSig = sig; paintSide(); }
  }

  function paintControls() {
    const p = P();
    ui.controls.textContent = '';
    if (!p) return;
    // Tap = 15°, hold = smooth 45°/s (STALKER ADR-044). The stop listens on window: the button may be redrawn meanwhile.
    const hold = d => ({onpointerdown: e => {
      e.preventDefault();
      p.target = null;
      p.heading = (p.heading + d + 360) % 360;
      let turned = d;
      const iv = setInterval(() => { const step = Math.sign(d) * WALK.turnRateDegPerS / 10; turned += step; p.heading = (p.heading + step + 360) % 360; }, 100);
      const stop = () => {
        clearInterval(iv); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop);
        control(p, 'lab.log.turn', {deg: Math.round(turned), heading: Math.round(p.heading)});
      };
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    }});
    ui.controls.append(
      h('b', {class: 'lab-who', style: {color: p.color}}, p.name),
      h('button', {type: 'button', title: t('lab.turn-cw'), ...hold(15)}, '⟳'),
      h('button', {type: 'button', class: p.walking ? 'is-on' : '', onclick: () => { p.walking = !p.walking; if (!p.walking) p.target = null; control(p, p.walking ? 'lab.log.walk' : 'lab.log.stop', {heading: Math.round(p.heading)}); paint(true); }},
        p.walking ? t('lab.stop') : t('lab.walk')),
      h('button', {type: 'button', title: t('lab.turn-ccw'), ...hold(-15)}, '⟲'),
      h('button', {type: 'button', title: t('lab.speed'), onclick: () => { p.mult = (p.mult + 1) % WALK.multipliers.length; control(p, 'lab.log.speed', {x: WALK.multipliers[p.mult]}); paint(true); }},
        `×${WALK.multipliers[p.mult]}`),
      h('span', {class: 'lab-sep'}),
      h('button', {type: 'button', class: gpsMode === 'real' ? 'is-on' : '', title: t('lab.gps-hint'),
        onclick: () => { gpsMode = gpsMode === 'real' ? 'ideal' : 'real'; journal(null, t(gpsMode === 'real' ? 'lab.gps.real' : 'lab.gps.ideal'), 'ctl'); paint(true); }}, gpsMode === 'real' ? t('lab.gps.real') : t('lab.gps.ideal')),
      h('button', {type: 'button', class: p.online ? '' : 'is-warn', onclick: () => { p.online = !p.online; journal(p, t(p.online ? 'lab.log.online' : 'lab.log.offline')); if (p.online) trySync(p); paint(true); }},
        p.online ? t('lab.net.on') : t('lab.net.off')),
      // stage 5a: the player's team
      h('select', {class: 'lab-team-select', title: t('lab.team'), 'aria-label': t('lab.team'), onchange: e => { p.team = e.target.value; journal(p, t('lab.log.team', e.target.value)); dispatch(p, {type: 'profile', team: p.team}); paint(true); save(); }},
        TEAMS.map(k => h('option', {value: k, selected: (p.team || 'A') === k}, t('lab.team-n', k)))),
      h('button', {type: 'button', title: t('lab.reload-hint'), onclick: () => {
        p.state = JSON.parse(JSON.stringify(p.state)); p.outbox = JSON.parse(JSON.stringify(p.outbox)); phoneTab = 'now'; p.hint = null; p.breath = null; // D-067: a restarted phone keeps the dots, the glow does not repeat
        journal(p, t('lab.log.reload')); paint(true);
      }}, t('lab.reload')),
      h('button', {type: 'button', class: 'danger', onclick: () => { if (confirm(t('lab.reset-confirm', p.name))) resetPlayer(p); }}, t('lab.reset')),
      players.length > 1 ? h('button', {type: 'button', class: 'danger', onclick: () => {
        players = players.filter(x => x !== p); selected = players[0]?.id ?? null; paint(true); save();
      }}, t('lab.remove')) : '');
    ui.controls.append(h('small', {class: 'lab-tip'}, map && map.getZoom() < OBJECTS_MIN_ZOOM ? t('ed.objects.zoom') : t('lab.tip')));
  }

  // «Ко мне» / «Слои» in the phone's toolbar (owner 2026-12-11)
  const mapTools = {me: () => pmap?.me(), layers: () => { pmap?.toggleLayers(); paintPhone(); }, following: () => pmap?.following() ?? true, layersOpen: () => pmap?.layersOpen() ?? false,
    fit: () => pmap?.fit(), buttons: () => pmap?.buttons() ?? {}};
  function paintPhone() {
    const p = P();
    if (!p) { ui.phone.textContent = ''; return; }
    // D-055: the invitations of this player — a counter on «Сейчас»; a new one buzzes (here: a line in the journal)
    const pv = viewOf(quest, p.state);
    // «Показать на карте» from a dialogue (D-112): the phone's map opens on the place, once
    if (pv.mapAsk) { labMapAsk = pv.mapAsk; phoneTab = 'map'; dispatch(p, {type: 'map-ask-done'}); return; }
    // D-067: the tab the scenario points at is open now — its dot goes (the dispatch paints again)
    if (pv.tabHints.includes(phoneTab)) { dispatch(p, {type: 'tab-seen', tab: phoneTab}); return; }
    const hs = hintStep(p.hint ?? null, pv.tabHints, Date.now(), pv.tabHintIds); // real time: the glow is a CSS animation
    p.hint = hs.state;
    const inv = badgeStep(p.badge || EMPTY_BADGE, invitesOf(pv), phoneTab === 'now');
    p.badge = inv.state;
    p.breath = badgeBreath(p.breath, inv.count, inv.added.length > 0, Date.now());
    if (inv.added.length) journal(p, t('lab.log.invite', inv.added.map(k => nameOfKey(pv, k)).join(', ')));
    renderPlayerScreen(ui.phone, {view: pv, device: deviceOf(quest), diary: p.state.diary, now: clock.now(), online: p.online, badges: {now: inv.count}, unseen: inv.state.unseen, hints: pv.tabHints, hintStyles: pv.tabHintStyles, glow: hs.glow, hintAge: hs.age,
      badgeAge: p.breath.since != null ? {now: Date.now() - p.breath.since} : {},
      queued: p.outbox.items?.length || 0, tab: phoneTab, onTab: tab => { phoneTab = tab; paint(true); },
      onAction: ev => dispatch(p, ev), onRedraw: () => paintPhone(), onShowOnMap: id => { labMapAsk = id; phoneTab = 'map'; paint(true); }, mapHost: L ? ui.mapHost : null, heading: p.heading, // the virtual player's way = its compass
      team: teamView(p), mapTools,
      onMapShown: () => { if (!pmap) pmap = createPlayerMap(L, ui.mapHost, {objects: pack.state === 'ready' ? objects : null, quest, storage, onFollow: () => paintPhone(), onSettings: () => paintPhone(),
        onOpenNow: sp => { const me = P(); const ev = me ? tapAction(sp, viewOf(quest, me.state)) : null; if (ev) dispatch(me, ev); else phoneTab = 'now'; paint(true); }}); pmap.resize(); },
      pack, onPack: downloadPack});
    // The phone's GPS: what the engine gets (noise in «real GPS» mode), not the true position.
    if (phoneTab === 'map' && pmap) pmap.update({view: viewOf(quest, p.state), state: p.state, dir: p.heading, team: teamView(p), now: clock.now(),
      gps: {...(p.fix || {lat: p.pos.lat, lon: p.pos.lon, accuracy: 3}), at: p.fix?.at ?? clock.now()}});
    if (phoneTab === 'map' && pmap && labMapAsk) { pmap.show(labMapAsk); labMapAsk = null; }
  }

  function paintSide() {
    const p = P();
    const keep = ui.side.querySelector('.lab-msg')?.value || '';
    ui.side.textContent = '';
    // organizer console (simple): send a message, end the game for a player
    const msg = h('input', {class: 'lab-msg', type: 'text', value: keep, placeholder: t('lab.pult.message'), 'aria-label': t('lab.pult.message')});
    const send = all => { if (!msg.value.trim()) return; for (const x of all ? players : [p]) dispatch(x, {type: 'organizer', action: 'message', text: msg.value}); msg.value = ''; };
    ui.side.append(
      h('details', {class: 'lab-pult', open: true}, h('summary', {}, t('lab.pult')),
        h('div', {class: 'ph-row'}, msg, h('button', {type: 'button', class: 'button', onclick: () => send(false)}, t('lab.pult.to-one')),
          h('button', {type: 'button', class: 'button', onclick: () => send(true)}, t('lab.pult.to-all'))),
        h('div', {class: 'ph-row'}, h('button', {type: 'button', class: 'button danger', disabled: !p?.state.startedAt || Boolean(p?.state.ended),
          onclick: () => dispatch(p, {type: 'organizer', action: 'end', text: t('play.ended')})}, t('lab.pult.end')))),
      p ? playerPanel(p) : '',
      h('details', {class: 'lab-share', open: Boolean(report.shareShown)}, h('summary', {}, t('lab.share')),
        h('p', {class: 'muted'}, t('lab.share.lead')),
        h('div', {class: 'ph-row'},
          h('button', {type: 'button', class: 'button', onclick: () => copyShareLink()}, t('lab.share.link')),
          h('button', {type: 'button', class: 'button', onclick: () => downloadReport()}, t('lab.share.download'))),
        report.shareShown ? h('textarea', {rows: 4, readonly: true, class: 'lab-share-text'}, report.shareShown) : ''),
      h('details', {class: 'lab-log', open: true}, h('summary', {}, t('lab.journal', server.length)),
        h('ol', {}, log.slice(-60).reverse().map(e => {
          const who = players.find(x => x.id === e.player);
          return h('li', {class: `k-${e.kind}`}, h('small', {}, new Date(e.at).toLocaleTimeString('ru-RU')),
            who ? h('b', {style: {color: who.color}}, ` ${who.name} `) : ' ', e.text);
        }))));
  }

  // The selected virtual player's state (scenario department 2026-12-02): variables, timers left, zones, backpack.
  function playerPanel(p) {
    const st = p.state;
    const now = clock.now();
    const row = (k, v) => h('li', {}, h('b', {}, `${k}: `), v);
    const vars = Object.entries(st.vars || {});
    const timers = Object.entries(st.timers || {});
    const zones = Object.entries(st.zones || {}).filter(([, z]) => z.inside).map(([id]) => (quest.zones || []).find(z => z.id === id)?.title || id);
    const near = Object.entries(st.chars || {}).filter(([, c]) => c.inside).map(([id]) => (quest.characters || []).find(c => c.id === id)?.title || id);
    const bag = Object.entries(st.items || {}).filter(([, it]) => it.at === 'player').map(([id, it]) => {
      const props = Object.entries(it.props || {}).map(([k, v]) => `${k}=${v}`).join(', ');
      return `${it.title || itemOf(id)?.title || itemOf(it.tpl)?.title || id}${id.includes('#') ? ` ${id.slice(id.indexOf('#'))}` : ''}${props ? ` (${props})` : ''}`;
    });
    return h('details', {class: 'lab-state', open: true}, h('summary', {}, t('lab.state', p.name)),
      h('ul', {},
        row(t('lab.state.vars'), vars.length ? vars.map(([k, v]) => `${k} = ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('; ') : '—'),
        row(t('lab.state.mem'), Object.keys(p.state.mem || {}).length ? Object.entries(p.state.mem).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join('; ').slice(0, 600) : '—'),
        row(t('lab.state.timers'), timers.length ? timers.map(([k, due]) => `${k}: ${Math.max(0, Math.ceil((due - now) / 1000))} с`).join('; ') : '—'),
        row(t('lab.state.props'), Object.keys(objectProps(quest, st)).length ? Object.entries(objectProps(quest, st)).map(([k, v]) => `${k}: ${Object.entries(v).map(([n, x]) => `${n} = ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(', ')}`).join('; ') : '—'),
        row(t('lab.state.zones'), zones.length ? zones.join(', ') : '—'),
        row(t('lab.state.near'), near.length ? near.join(', ') : '—'),
        row(t('lab.state.bag'), bag.length ? bag.join('; ') : '—'),
        row(t('lab.state.asks'), Object.keys(st.asks || {}).length ? Object.keys(st.asks).join(', ') : '—')));
  }

  // Test files (docs/LAB_RUN_FORMAT.md): played on the real engine without a screen, PASS/FAIL per expectation.
  // Built once (not redrawn with the journal), so a pasted file is not lost.
  function testsPanel() {
    const area = h('textarea', {rows: 6, spellcheck: false, placeholder: t('lab.test.placeholder'), 'aria-label': t('lab.test')});
    const out = h('div', {class: 'lab-test-out', role: 'status'});
    const file = h('input', {type: 'file', accept: '.json,application/json', onchange: async e => {
      const f = e.target.files?.[0]; if (f) area.value = await f.text();
    }});
    const run = () => {
      out.textContent = '';
      let data;
      if (!area.value.trim()) { out.append(h('p', {class: 'imp-bad'}, t('lab.run.empty'))); return; } // nothing to run: say what to do
      try { data = JSON.parse(area.value); } catch (error) { out.append(h('p', {class: 'imp-bad'}, t('imp.broken', error.message))); return; }
      const r = runLab(quest, data);
      const other = data.quest && data.quest !== quest.id;
      lastTest = {title: String(data.title || ''), quest: data.quest || null, ok: r.ok, passed: r.passed, failed: r.failed,
        fails: r.results.filter(x => !x.pass).map(x => ({n: x.n, player: x.player, what: x.what, detail: x.detail || ''}))};
      out.append(
        other ? h('p', {class: 'imp-bad'}, t('lab.test.other-quest', data.quest)) : '',
        h('p', {class: r.ok ? 'imp-ok' : 'imp-bad'}, r.ok ? t('lab.test.pass', r.passed) : t('lab.test.fail', r.failed, r.passed + r.failed)),
        h('ol', {class: 'lab-test-list'}, r.results.map(x => h('li', {class: x.pass ? 'is-pass' : 'is-fail'},
          `${x.pass ? '✓' : '✗'} ${x.n}. ${x.player ? `${x.player}: ` : ''}${x.what}${x.detail ? ` — ${x.detail}` : ''}`))));
      journal(null, r.ok ? t('lab.test.pass', r.passed) : t('lab.test.fail', r.failed, r.passed + r.failed), r.ok ? 'completed' : 'failed');
      sendReport(true);
    };
    return h('details', {class: 'lab-tests'}, h('summary', {}, t('lab.test')),
      h('p', {class: 'muted'}, t('lab.test.lead')), file, area,
      h('button', {type: 'button', class: 'button primary', onclick: run}, t('lab.test.run')), out);
  }

  // --- open / close ------------------------------------------------------------------------------------------------------
  async function open(id) {
    close();
    root.textContent = t('lab.loading');
    let areas = [];
    try { areas = await areaSource.list(); } catch (error) { record('lab.areas', errorData(error)); }
    try {
      if (id) {
        const cloud = await ensureCloud?.();
        if (!cloud) { location.hash = '#organizer'; return; }
        quest = toV2(await cloud.loadQuest(id));
        if (!quest) { root.textContent = t('lab.old-format'); return; }
      } else {
        if (!areas.length) { root.textContent = t('lab.no-area'); return; }
        quest = demoQuest(areas[0].bbox);
        // the demo's script as edited in the block editor (#script), kept in this browser
        try { const s = JSON.parse(storage?.getItem('qg.demo.script') || 'null'); if (s?.code !== undefined) quest.script = s; } catch {}
      }
    } catch (error) {
      record('lab.quest', errorData(error));
      root.textContent = t('ed.load-error', error?.code || 'unknown');
      return;
    }
    quest = upgraded(quest); // as it plays: zone references of task places resolved (D-042)
    if (id) areas = areas.filter(a => connectedIds(quest).includes(a.id)); // менеджер участков: only the quest's own
    const first = quest.nodes.find(n => Number.isFinite(n.place?.lat))?.place
      || (quest.zones || []).find(z => Number.isFinite(z.place?.lat))?.place;
    // the quest's area under its first place; an empty world (no places yet) plays on its first connected area
    const area = areaAt(areas, first) || areas[0] || null;
    origin = area ? {lat: (area.bbox.south + area.bbox.north) / 2, lon: (area.bbox.west + area.bbox.east) / 2}
      : first ? {lat: first.lat, lon: first.lon} : {lat: 50.98, lon: 11.03};
    objects = null; obstacles = [];
    if (area) {
      try { const built = await areaSource.load(area.id); objects = built.objects; obstacles = obstaclesFromObjects(objects, origin); }
      catch (error) { record('lab.objects', errorData(error)); }
    }
    try { await checkPack(area); } catch (error) { record('lab.pack', errorData(error)); }
    const saved = load();
    players = []; server = []; log = []; selected = null;
    report = {dirty: true, cloud: undefined, last: 0, state: 'wait', at: null, busy: false};
    if (saved?.v === 1 && Array.isArray(saved.players)) {
      players = saved.players.map(p => ({...p, syncing: false, sinceGps: 0}));
      server = saved.server || []; log = saved.log || []; gpsMode = saved.gpsMode || 'ideal'; selected = saved.selected;
      clock = createClock({offset: null});
      clock.skip((saved.gameNow || Date.now()) - clock.now());
      clock.setSpeed(saved.speed || 1);
      if (saved.rev !== questRev()) journal(null, t('lab.log.quest-changed'), 'warn');
      journal(null, t('lab.log.restored'));
    } else clock = createClock();
    build();
    for (const p of players) if (!p.state?.startedAt) dispatch(p, {type: 'start'}); // saved before the world started by itself
    if (!players.length) addPlayer();
    if (pack.state === 'none' || pack.state === 'changed') downloadPack(); // the game map comes by itself, in the background
    lastGame = clock.now();
    paint(true);
    try { await startMap(); } catch (error) { record('lab.map', errorData(error)); ui.map.textContent = t('ed.map-error'); }
    moveMarkers();
    timer = setInterval(tick, 100);
  }

  function close() {
    clearInterval(timer); timer = null;
    if (quest && players.length) { save(); sendReport(); }
    map?.remove(); map = null; markers.clear(); zoneLayer = null;
    pmap?.destroy(); pmap = null;
    updates.set(false);
  }

  return {open, close, get players() { return players; }, get quest() { return quest; }, flush: save};
}

// the name of an invitation for the journal: the zone's, character's, thing's or task's title
function nameOfKey(view, key) {
  const id = key.slice(key.indexOf(':') + 1);
  return (view.near || []).find(n => `${n.kind}:${n.id}` === key)?.title || (view.items || []).find(i => i.id === id)?.title || id;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

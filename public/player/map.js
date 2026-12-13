// The player's map (owner 2026-11-28, Э2 step 3): our map from Broker data (works without a connection) + the OSM
// picture while there is one; a layers menu like Trip Group — the player picks the picture, our map and the real
// names; the scenario's game names and labels cannot be hidden. Shows the player with GPS accuracy, the current
// tasks by «по пути видно», done ones grey. Size of texts, marks and buttons — smaller / larger, kept on the phone.
// First in the lab's phone; the real player's screen (Э3) uses the same module.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {createObjectLayer} from '../map/layer.js';
import {createTextLayer} from '../map/textlayer.js';
import {realTexts, gameTexts} from '../map/text.js';
import {byContour, zoneRadius} from '../engine/arrival.js';
import {zoneOutline} from '../engine/shape.js';
import {playerPlaces, loadMapSettings, saveMapSettings, SIZES} from './mapdata.js';
import {createFogLayer} from '../map/foglayer.js';
import {spotsOf} from './invites.js';
import {goalsOf} from './goals.js';
import {goalDistance} from '../engine/nav.js';

const COLOR = {active: '#e67700', other: '#d9a066', done: '#868e96'};

/**
 * host — a DOM element that lives as long as the map (the phone screen re-renders around it).
 * objects — Broker objects of the area (or null); quest — v2.
 */
export function createPlayerMap(L, host, {objects = null, quest, storage = globalThis.localStorage, onSettings = () => {}, onFollow = () => {}, onOpenNow = () => {}} = {}) {
  let settings = loadMapSettings(storage);
  host.classList.add('pmap');
  const box = h('div', {class: 'pmap-map'});
  const panel = h('div', {class: 'pmap-panel', hidden: true});
  // «Ко мне» and «Слои» live in the screen's toolbar with the team signals (owner 2026-12-11): the map stays clear
  // D-055: «подойди ближе — N м» after a tap on a place out of range (a short line over the map, as a snackbar)
  const toast = h('div', {class: 'pmap-toast', role: 'status', hidden: true});
  let toastTimer = null;
  host.append(box, panel, toast);

  const map = L.map(box, {zoomControl: false, attributionControl: true, maxZoom: 20});
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
  const layer = createObjectLayer(L, map, {interactive: false});
  if (objects) layer.setObjects(objects);
  const byKey = new Map((objects || []).map(o => [o.key, o]));
  if (!map.getPane('pmap-zones')) map.createPane('pmap-zones').style.zIndex = '420';
  const zones = L.layerGroup().addTo(map);
  // D-055: tappable places — in range they change their look and open «Сейчас»
  const spots = L.layerGroup().addTo(map);
  // stage 5a: teammates (squad markers) and the team's pings
  const mates = L.layerGroup().addTo(map);
  let teamSig = '';
  function drawTeam(team) {
    const sig = JSON.stringify(team ? [team.members.map(m => [m.id, Math.round(m.lat * 1e5), Math.round(m.lon * 1e5), m.stale]), team.pings.map(p => p.id)] : null);
    if (sig === teamSig) return;
    teamSig = sig;
    mates.clearLayers();
    for (const m of team?.members || []) {
      L.marker([m.lat, m.lon], {interactive: false, keyboard: false, zIndexOffset: 900,
        icon: L.divIcon({className: '', iconSize: [14, 14], iconAnchor: [7, 7], html: `<div class="pmap-mate${m.stale ? ' is-stale' : ''}" style="background:${m.mate ? m.color || '#2f9e44' : '#868e96'}"></div>`})}).addTo(mates);
    }
    for (const p of team?.pings || []) {
      L.circle([p.lat, p.lon], {radius: 25, color: '#f08c2e', weight: 2, fillColor: '#f5b13d', fillOpacity: 0.15, interactive: false}).addTo(mates);
    }
    teamTexts = [...(team?.members || []).map(m => ({kind: 'label', text: m.name, at: [m.lat, m.lon]})),
      ...(team?.pings || []).map(p => ({kind: 'label', text: `${p.name}: ${t(`play.ping.${p.kind}`)}`, icon: p.icon, at: [p.lat, p.lon]}))];
    placesSig = ''; // the labels go with the game texts
  }
  let teamTexts = [];
  const fog = createFogLayer(L, map); // Free Play stage 3: under the game zones, over the map
  const texts = createTextLayer(L, map, {pane: 'pmap-texts', zIndex: 590, obstacles: () => meBox()});
  texts.setReal(objects ? realTexts(objects) : []);
  let me = null, acc = null, fix = null, heading = 0, follow = true, placesSig = '', gameBase = gameTexts(quest, byKey);
  const credit = t('ed.objects.credit');

  // The player moves the map by hand → stop following until «Ко мне».
  map.on('dragstart', () => { if (follow) { follow = false; onFollow(false); } });

  function meBox() {
    if (!fix) return [];
    const p = map.latLngToContainerPoint([fix.lat, fix.lon]);
    const r = 14 * SIZES[settings.size];
    return [{x: p.x, y: p.y, hw: r, hh: r, a: 0}];
  }

  function apply() {
    const scale = SIZES[settings.size];
    host.style.setProperty('--pm-scale', String(scale));
    if (settings.osm && !map.hasLayer(osm)) osm.addTo(map);
    if (!settings.osm && map.hasLayer(osm)) osm.remove();
    layer.setVisible(settings.objects);
    layer.setOverlay(settings.osm); // on the picture our objects are light, so the picture stays readable
    box.classList.toggle('no-tiles', !settings.osm);
    map.attributionControl.removeAttribution(credit);
    if (settings.objects && !settings.osm) map.attributionControl.addAttribution(credit);
    texts.setShowReal(settings.names);
    texts.setScale(scale);
    if (me) me.setIcon(meIcon());
  }

  function change(patch) {
    settings = {...settings, ...patch};
    if (!settings.osm && !settings.objects) settings.objects = true;
    saveMapSettings(settings, storage);
    apply(); renderPanel(); onSettings(settings);
  }

  function renderPanel() {
    if (panel.hidden) return;
    panel.textContent = '';
    const row = (key, label, hint) => h('label', {class: 'pmap-row'},
      h('input', {type: 'checkbox', checked: settings[key], onchange: e => change({[key]: e.target.checked})}),
      h('span', {}, label, hint ? h('small', {}, hint) : null));
    panel.append(
      row('osm', t('pmap.osm'), settings.osm ? t('pmap.osm-hint') : null),
      row('objects', t('pmap.objects')),
      row('names', t('pmap.names')),
      h('label', {class: 'pmap-row is-fixed'}, h('input', {type: 'checkbox', checked: true, disabled: true}), h('span', {}, t('pmap.game'))),
      h('div', {class: 'pmap-size'}, h('span', {}, t('pmap.size')),
        Object.keys(SIZES).map(k => h('button', {type: 'button', class: settings.size === k ? 'is-on' : '', 'aria-pressed': String(settings.size === k),
          onclick: () => change({size: k})}, t(`pmap.size.${k}`)))));
  }

  function meIcon() {
    const s = Math.round(28 * SIZES[settings.size]);
    return L.divIcon({className: '', iconSize: [s, s], iconAnchor: [s / 2, s / 2],
      html: `<div class="pmap-me" style="width:${s}px;height:${s}px"><i style="transform-origin:5px ${9 + s / 2 - 3}px;transform:rotate(${Math.round(heading)}deg)"></i></div>`});
  }

  function centre(force = false) {
    if (!fix) return;
    if (force || follow) map.setView([fix.lat, fix.lon], force ? Math.max(map.getZoom(), 17) : map.getZoom(), {animate: false});
  }

  // D-055: a place in range — a large badge with its emoji, a pulsing ring and «нажми»; out of range — an invisible
  // tap target over its label (the label itself is drawn by the text layer). The game never switches the tab itself.
  function drawSpots(list) {
    spots.clearLayers();
    const k = SIZES[settings.size];
    for (const sp of list) {
      const s = Math.round((sp.ready ? 44 : 36) * k);
      // DOM nodes, not an HTML string: the scenarist's emoji and titles are never parsed as markup
      const html = h('div', {class: sp.ready ? 'pmap-spot is-ready' : 'pmap-spot', style: `--s:${s}px`},
        sp.ready ? [h('b', {}, sp.icon), h('span', {}, t('pmap.spot.tap'))] : []);
      // in range the badge stands over the place like a pin (the player's own mark is usually right on it)
      const m = L.marker([sp.place.lat, sp.place.lon], {keyboard: false, zIndexOffset: sp.ready ? 1100 : 0, title: sp.title,
        icon: L.divIcon({className: '', iconSize: [s, s], iconAnchor: sp.ready ? [s / 2, s + 34] : [s / 2, s / 2], html})});
      m.on('click', () => (sp.ready ? onOpenNow(sp) : closer(sp)));
      m.addTo(spots);
    }
  }
  function closer(sp) {
    const d = fix ? goalDistance(sp.place, fix) : null;
    toast.textContent = d === null ? t('pmap.spot.no-gps') : d >= 1 ? t('pmap.spot.closer', sp.title || sp.icon, Math.round(d)) : t('pmap.spot.almost', sp.title || sp.icon);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  function drawPlaces(view, state) {
    // D-057: the goal in focus is bright, the other open goals are muted (the tracked quest of Witcher 3 / RDR2)
    const focusId = goalsOf(view).focus?.id ?? null;
    const list = playerPlaces(quest, view, state).map(p => (p.status === 'active' && p.id !== focusId ? {...p, status: 'other'} : p));
    const spotList = spotsOf(view, list.filter(p => p.status !== 'done').map(p => p.id));
    const sig = JSON.stringify([spotList.map(x => [x.key, x.ready, x.place.lat, x.place.lon]), settings.size, list.map(p => [p.id, p.status]), (view?.onMap || []).map(i => i.id + i.at), (view?.zones || []).map(z => [z.id, z.inside, z.state, z.locked]), (view?.chars || []).map(c => [c.id, c.near, c.place?.lat, c.place?.lon]), view?.nav?.marker ?? null]);
    if (sig === placesSig) return;
    placesSig = sig;
    zones.clearLayers();
    drawSpots(spotList);
    for (const p of list) {
      const c = COLOR[p.status];
      const opts = {pane: 'pmap-zones', color: c, weight: p.status === 'active' ? 3 : 1.5, fillColor: c, fillOpacity: p.status === 'active' ? 0.18 : 0.08, interactive: false};
      if (byContour(p.place)) {
        const sh = p.place.shape;
        (sh.type === 'area' ? L.polygon(sh.rings, opts) : L.polyline(sh.path, {...opts, weight: opts.weight + 3})).addTo(zones);
      } else L.circle([p.place.lat, p.place.lon], {...opts, radius: p.place.radiusM || 20}).addTo(zones);
    }
    // K3: zones the organizer made visible. D-049: the colour tells the state — outside blue, inside green, being
    // explored yellow, explored green, locked red; a thin dashed line shows the margin the GPS gets (where «inside» starts)
    for (const z of view?.zones || []) {
      const c = zoneColour(z);
      const opts = {pane: 'pmap-zones', color: c, weight: z.inside ? 3 : 1.5, fillColor: c, fillOpacity: z.inside || z.state === 'done' ? 0.22 : 0.1, dashArray: z.inside ? null : '6 4', interactive: false};
      const margin = zoneRadius(z.place); // the engine's own margin: the line where «inside» starts
      const edge = {pane: 'pmap-zones', color: c, weight: 1.5, opacity: 0.9, fill: false, dashArray: '4 6', interactive: false};
      if (byContour(z.place)) {
        const sh = z.place.shape;
        (sh.type === 'area' ? L.polygon(sh.rings, opts) : L.polyline(sh.path, {...opts, weight: opts.weight + 3})).addTo(zones);
        if (margin) L.polyline(zoneOutline(sh, margin), edge).addTo(zones);
      } else {
        L.circle([z.place.lat, z.place.lon], {...opts, radius: z.place.radiusM || 20}).addTo(zones);
        if (Number(z.place.playerRadiusM) > 0) L.circle([z.place.lat, z.place.lon], {...edge, radius: margin}).addTo(zones);
      }
    }
    // navigation (owner 2026-12-06): the goal's marker — a ring «примерно» (the goal is somewhere inside) or a 🎯 label
    const mk = view?.nav?.marker;
    if (mk && !mk.exact) L.circle([mk.lat, mk.lon], {pane: 'pmap-zones', radius: mk.radiusM, color: '#f08c2e', weight: 2, dashArray: '4 6', fillColor: '#f5b13d', fillOpacity: 0.12, interactive: false}).addTo(zones);
    const goal = mk ? [{kind: 'label', text: view.nav.title, icon: '🎯', at: [mk.lat, mk.lon]}] : [];
    // the current tasks' titles go with the game texts: always shown, never hidden behind real names
    // K2: things lying at steps' places show with their emoji (always, like the scenario's own labels)
    const things = (view?.onMap || []).map(i => ({kind: 'label', text: i.title, icon: i.icon, at: [i.place.lat, i.place.lon]}));
    // K4: characters — their emoji and name where they stand
    const people = (view?.chars || []).filter(c => Number.isFinite(c.place?.lat)).map(c => ({kind: 'label', text: c.title, icon: c.icon, at: [c.place.lat, c.place.lon]}));
    texts.setGame([...gameBase, ...goal, ...teamTexts, ...things, ...people, ...(view?.zones || []).filter(z => z.title).map(z => ({kind: 'label', text: z.title, at: [z.place.lat, z.place.lon]})),
      ...list.filter(p => p.status !== 'done' && p.title)
      .map(p => ({kind: 'label', text: p.title, at: [p.place.lat, p.place.lon]}))]);
  }

  apply();
  const first = quest?.nodes?.find(n => Number.isFinite(n.place?.lat))?.place;
  map.setView(first ? [first.lat, first.lon] : [50.98, 11.03], 17); // until the first GPS fix

  return {
    /** «Ко мне»: follow the player again. */
    me() { const was = follow; follow = true; centre(true); if (!was) onFollow(true); },
    /** «Слои»: open / close the panel of layers over the map. */
    toggleLayers() { panel.hidden = !panel.hidden; renderPanel(); return !panel.hidden; },
    following: () => follow,
    layersOpen: () => !panel.hidden,
    /** view — engine viewOf; state — the player's state; gps — {lat, lon, accuracy} or null; dir — heading in degrees. */
    update({view, state, gps, dir = 0, team = null}) {
      fog.set(state?.fog);
      drawTeam(team);
      drawPlaces(view, state);
      if (gps) {
        fix = gps; heading = dir;
        if (!me) {
          acc = L.circle([gps.lat, gps.lon], {radius: gps.accuracy || 5, color: '#1c7ed6', weight: 1, fillColor: '#1c7ed6', fillOpacity: 0.12, interactive: false}).addTo(map);
          me = L.marker([gps.lat, gps.lon], {icon: meIcon(), interactive: false, keyboard: false, zIndexOffset: 1000}).addTo(map);
          centre(true);
        } else {
          acc.setLatLng([gps.lat, gps.lon]).setRadius(gps.accuracy || 5);
          me.setLatLng([gps.lat, gps.lon]);
          if (me._qgDir !== Math.round(heading)) { me._qgDir = Math.round(heading); me.setIcon(meIcon()); }
          centre();
        }
      }
    },
    /** Our map arrived (the game pack is downloaded). */
    setObjects(list) {
      layer.setObjects(list || []);
      for (const o of list || []) byKey.set(o.key, o);
      texts.setReal(list ? realTexts(list) : []);
      gameBase = gameTexts(quest, byKey); placesSig = '';
      apply();
    },
    /** The quest was edited (names, labels). */
    setQuest(q) { quest = q; gameBase = gameTexts(quest, byKey); placesSig = ''; },
    /** After the host was shown or resized. */
    resize() { map.invalidateSize(); texts.redraw(); },
    destroy() { map.remove(); host.textContent = ''; },
    get settings() { return settings; },
    get map() { return map; },
  };
}

// D-049: the state of a zone on the player's map (the scenario department's table)
export function zoneColour(z) {
  if (z.locked) return '#c92a2a';
  if (z.state === 'active') return '#e0a800';
  if (z.state === 'done' || z.inside) return '#2f9e44';
  return '#2a6fb0';
}

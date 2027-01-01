// The player's map (owner 2026-11-28, Э2 step 3): our map from Broker data (works without a connection) + the OSM
// picture while there is one; a layers menu like Trip Group — the player picks the picture, our map and the real
// names; the scenario's game names and labels cannot be hidden. Shows the player with GPS accuracy, the current
// tasks by «по пути видно», done ones grey. Size of texts, marks and buttons — smaller / larger, kept on the phone.
// First in the lab's phone; the real player's screen (Э3) uses the same module.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {createObjectLayer} from '../map/layer.js';
import {createTextLayer} from '../map/textlayer.js';
import {realTexts, gameTexts, mergeLabels} from '../map/text.js';
import {byContour} from '../engine/arrival.js';
import {THEMES} from './theme.js';
import {playerPlaces, placeShapes, loadMapSettings, saveMapSettings, cleanMapSettings, SIZES, ME_DIRS, ME_COLOURS, MAP_BUTTONS, MAP_DEFAULTS, REFOLLOW} from './mapdata.js';
import {makeBasemap, allowedBasemaps, pickBasemap, NO_BASEMAP} from '../map/basemaps.js';
import {addPoint, trailSegments, TRAIL_TAILS, TRAIL_COLOURS, TRAIL_STYLES} from './trail.js';
import {createGridLayer, gridStyle, changeGrid, GRID_PRESET_IDS, GRID_COLOURS, GRID_WIDTHS, GRID_OPACITIES, GRID_FONTS} from './grid.js';
import {createFogLayer} from '../map/foglayer.js';
import {spotsOf} from './invites.js';
import {goalsOf} from './goals.js';
import {goalDistance, SECTOR_SHEET} from '../engine/nav.js';
import Geohash from '../vendor/latlon-geohash/latlon-geohash.js';
import {attachMarks} from './marks-host.js';
import {soundRows} from './my-sounds-panel.js';

const COLOR = {active: '#e67700', other: '#d9a066', done: '#868e96'};
const CHAR_COLOUR = '#a61e4d'; // as the lab draws characters

/**
 * host — a DOM element that lives as long as the map (the phone screen re-renders around it).
 * objects — Broker objects of the area (or null); quest — v2.
 */
export function createPlayerMap(L, host, {objects = null, quest, storage = globalThis.localStorage, onSettings = () => {}, onFollow = () => {}, onOpenNow = () => {}, onLongPress = null, marksTool = null, onMarks = () => {}} = {}) {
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
  // the source line: short, the whole text on a tap (a credit must stay reachable — OSM / Esri terms)
  // developer mode (owner 2026-12-16): a long press / right click on the map sends the virtual figure there
  if (onLongPress) map.on('contextmenu', e => { e.originalEvent?.preventDefault?.(); onLongPress({lat: e.latlng.lat, lon: e.latlng.lng}); });
  map.attributionControl.getContainer()?.addEventListener('click', e => { if (e.target.tagName !== 'A') e.currentTarget.classList.toggle('is-open'); });
  // D-063: the picture (OSM / OpenTopoMap / Esri) as the quest allows, + / −, the scale bar (Leaflet's own controls)
  let baseId = null, baseLayer = null;
  const zoomCtl = L.control.zoom({position: 'bottomright', zoomInTitle: t('pmap.zoom-in'), zoomOutTitle: t('pmap.zoom-out')});
  const scaleCtl = L.control.scale({position: 'bottomleft', imperial: false, maxWidth: 110});
  // D-063: the arrow at the screen's edge to the goal in focus when it is off the screen (an off-screen indicator)
  const edge = h('div', {class: 'pmap-edge', hidden: true}, h('b', {}), h('span', {}));
  // an arrow drawn, not a glyph: emoji fonts draw «➤» in their own direction
  edge.firstChild.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 12h12M11 6l6 6-6 6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  host.append(edge);
  // D-065: «помехи» — the scenario closed the map: the tab stays, its reason covers the map (mapOff)
  const offBox = h('div', {class: 'pmap-off', role: 'status', hidden: true}, h('b', {}, '📡'), h('p', {}));
  host.append(offBox);
  // D-063: the player's trail (only on this phone; the scenarist may forbid it)
  const trailLayer = L.layerGroup().addTo(map);
  // D-105: the Geohash grid — the look follows the screen theme the phone frame shows (day / night / black / red)
  const screenTheme = () => { const f = host.closest?.('.phone-frame'); return f?.dataset.tint === 'red' ? 'red' : (f?.dataset.theme || 'day'); };
  let gridTheme = '';
  const grid = createGridLayer(L, map, {style: () => gridStyle(settings.grid, screenTheme())});
  const trailKey = `qg.trail.${quest?.id || 'lab'}`;
  let trail = [];
  try { trail = JSON.parse(storage?.getItem(trailKey) || '[]'); if (!Array.isArray(trail)) trail = []; } catch { trail = []; }
  let trailSaved = trail.length, trailSig = '';
  let refollowTimer = null, lastView = null, lastAt = Date.now(), mapSig = 'null';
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

  // The player moves the map by hand → stop following until «Ко мне» (or by itself after N s — the gear's setting).
  map.on('dragstart', () => {
    if (follow) { follow = false; onFollow(false); }
    clearTimeout(refollowTimer);
    armRefollow();
  });
  // «Ко мне» by itself after N s — not while the player draws his marks (the map must stay under the finger)
  function armRefollow() {
    clearTimeout(refollowTimer);
    if (settings.refollow) refollowTimer = setTimeout(() => { if (!follow && !myMarks?.isOpen()) { follow = true; centre(true); onFollow(true); } }, settings.refollow * 1000);
  }
  map.on('moveend zoomend', () => drawEdge());
  // D-100 step 1: «Мои пометки» — the player's own drawings on this phone (Trip Group's tool, Leaflet-Geoman)
  const myMarks = marksTool ? attachMarks(L, map, host, {storage, say: text => say(text), loadTool: marksTool, onBusy: () => onMarks()}) : null;

  let readySpots = []; // D-055 badges in range: texts keep out of them (scenarist's letter 2026-12-18 — «нажми» over the name)
  function meBox() {
    const k = SIZES[settings.size];
    const out = readySpots.map(sp => {
      const p = map.latLngToContainerPoint([sp.place.lat, sp.place.lon]), s = Math.round(44 * k);
      return {x: p.x, y: p.y - s / 2 - 34, hw: s / 2 + 4, hh: s / 2 + 12, a: 0};
    });
    if (!fix) return out;
    const p = map.latLngToContainerPoint([fix.lat, fix.lon]);
    const r = 14 * k;
    return [...out, {x: p.x, y: p.y, hw: r, hh: r, a: 0}];
  }

  function apply() {
    const scale = SIZES[settings.size];
    host.style.setProperty('--pm-scale', String(scale));
    const id = pickBasemap(quest, settings.base, lastView?.map?.basemaps);
    if (id !== baseId) {
      baseLayer?.remove();
      baseLayer = id === NO_BASEMAP ? null : makeBasemap(L, id).addTo(map);
      baseLayer?.bringToBack?.();
      baseId = id;
      box.dataset.base = id; // the night mode dims a photo and turns a drawn map dark (style.css)
    }
    const picture = id !== NO_BASEMAP;
    layer.setVisible(settings.objects);
    layer.setOverlay(picture); // on the picture our objects are light, so the picture stays readable
    box.classList.toggle('no-tiles', !picture);
    map.attributionControl.removeAttribution(credit);
    if (settings.objects && !picture) map.attributionControl.addAttribution(credit);
    const ctl = (c, on) => { if (on && !c._map) c.addTo(map); if (!on && c._map) c.remove(); };
    ctl(zoomCtl, buttonOn('zoom'));
    ctl(scaleCtl, buttonOn('scale'));
    const off = lastView?.map?.off;
    offBox.hidden = !off;
    if (off) offBox.lastChild.textContent = off.trim() || t('pmap.off');
    trailSig = '';
    drawTrail();
    drawEdge();
    gridTheme = screenTheme(); grid.set(settings.grid.on);
    texts.setShowReal(settings.names);
    texts.setScale(scale);
    if (me) me.setIcon(meIcon());
  }

  function change(patch) {
    settings = cleanMapSettings({...settings, ...patch});
    saveMapSettings(settings, storage);
    apply(); renderPanel(); onSettings(settings);
  }

  // D-063: the gear menu — the picture, what the screen shows, the screen and the trail, sizes, reset
  function renderPanel() {
    if (panel.hidden) return;
    panel.textContent = '';
    const check = (on, label, onchange, hint) => h('label', {class: 'pmap-row'},
      h('input', {type: 'checkbox', checked: on, onchange: e => onchange(e.target.checked)}),
      h('span', {}, label, hint ? h('small', {}, hint) : null));
    const choice = (label, items, current, onpick) => h('div', {class: 'pmap-size'}, h('span', {}, label),
      h('div', {class: 'pmap-choices'}, items.map(([v, text]) => h('button', {type: 'button', class: current === v ? 'is-on' : '', 'aria-pressed': String(current === v),
        onclick: () => onpick(v)}, text))));
    const head = text => h('h4', {class: 'pmap-head'}, text);
    const {allowed} = allowedBasemaps(quest, lastView?.map?.basemaps);
    const base = pickBasemap(quest, settings.base, lastView?.map?.basemaps);
    const tr = settings.trail;
    const setTrail = patch => change({trail: {...tr, ...patch}});
    const gr = settings.grid, look = gridStyle(gr, screenTheme());
    const setGrid = patch => change({grid: changeGrid(gr, patch, screenTheme())});
    const swatches = (label, cur, key) => h('div', {class: 'pmap-size'}, h('span', {}, label), h('div', {class: 'pmap-choices'},
      GRID_COLOURS.map(c => h('button', {type: 'button', class: `pmap-swatch${cur === c ? ' is-on' : ''}`, style: `--c:${c}`, 'aria-label': c, 'aria-pressed': String(cur === c), onclick: () => setGrid({[key]: c})}))));
    panel.append(
      h('div', {class: 'pmap-panel-top'}, h('b', {}, t('pmap.settings')), h('button', {type: 'button', class: 'button', onclick: () => { panel.hidden = true; onSettings(settings); }}, t('pmap.close'))),
      // D-073: the handbook — its section of the gear (the event bubbles up to the player's screen)
      h('button', {type: 'button', class: 'button pmap-help', onclick: e => e.currentTarget.dispatchEvent(new CustomEvent('qg-help', {bubbles: true, detail: {topic: 'gear.base'}}))}, t('phelp.open')),
      head(t('pmap.h.base')),
      h('div', {class: 'pmap-bases'}, [...allowed, NO_BASEMAP].map(id => h('label', {class: 'pmap-row'},
        h('input', {type: 'radio', name: 'pmap-base', checked: base === id, onchange: () => change({base: id})}), h('span', {}, t(`pmap.base.${id}`))))),
      check(settings.objects, t('pmap.objects'), v => change({objects: v})),
      check(settings.names, t('pmap.names'), v => change({names: v})),
      h('label', {class: 'pmap-row is-fixed'}, h('input', {type: 'checkbox', checked: true, disabled: true}), h('span', {}, t('pmap.game'))),
      // D-105: the Geohash grid and its look (presets for the screen modes, or the player's own)
      check(gr.on, t('pmap.grid'), v => setGrid({on: v}), t('pmap.grid-hint')),
      ...(gr.on ? [
        choice(t('pmap.grid.preset'), GRID_PRESET_IDS.map(k => [k, t(`pmap.grid.preset.${k}`)]), gr.preset, k => setGrid({preset: k})),
        swatches(t('pmap.grid.colour'), look.colour, 'colour'),
        choice(t('pmap.grid.width'), GRID_WIDTHS.map(v => [v, String(v)]), look.width, v => setGrid({width: v})),
        choice(t('pmap.grid.opacity'), GRID_OPACITIES.map(v => [v, `${Math.round(v * 100)}%`]), look.opacity, v => setGrid({opacity: v})),
        choice(t('pmap.grid.font'), GRID_FONTS.map(v => [v, String(v)]), look.font, v => setGrid({font: v})),
        swatches(t('pmap.grid.label'), look.label, 'label'),
      ] : []),
      head(t('pmap.h.buttons')),
      ...MAP_BUTTONS.map(k => check(settings.buttons[k], t(`pmap.btn.${k}`), v => change({buttons: {...settings.buttons, [k]: v}}))),
      head(t('pmap.h.screen')),
      choice(t('pmap.theme'), THEMES.map(k => [k, t(`pmap.theme.${k}`)]), settings.theme, k => change({theme: k})),
      check(settings.wake, t('pmap.wake'), v => change({wake: v}), t('pmap.wake-hint')),
      choice(t('pmap.refollow'), REFOLLOW.map(v => [v, v ? t('pmap.sec', v) : t('pmap.never')]), settings.refollow, v => change({refollow: v})),
      choice(t('pmap.size'), Object.keys(SIZES).map(k => [k, t(`pmap.size.${k}`)]), settings.size, k => change({size: k})),
      choice(t('pmap.dir'), ME_DIRS.map(k => [k, t(`pmap.dir.${k}`)]), settings.dir, k => change({dir: k})),
      choice(t('pmap.colour'), Object.keys(ME_COLOURS).map(k => [k, t(`pmap.colour.${k}`)]), settings.colour, k => change({colour: k})),
      // D-107: the player's own notification sounds and vibration (kept on this phone)
      ...soundRows({check, head, redraw: renderPanel}),
      ...(trailAllowed() ? [
        head(t('pmap.h.trail')),
        check(tr.on, t('pmap.trail'), v => setTrail({on: v}), trailShown() ? t('pmap.trail-hint') : t('pmap.trail-hidden')),
        ...(tr.on ? [
          choice(t('pmap.trail.tail'), TRAIL_TAILS.map(v => [v, v ? t('pmap.min', v) : t('pmap.trail.all')]), tr.tail, v => setTrail({tail: v})),
          check(tr.fade, t('pmap.trail.fade'), v => setTrail({fade: v})),
          h('div', {class: 'pmap-size'}, h('span', {}, t('pmap.trail.colour')), h('div', {class: 'pmap-choices'},
            TRAIL_COLOURS.map(c => h('button', {type: 'button', class: `pmap-swatch${tr.colour === c ? ' is-on' : ''}`, style: `--c:${c}`, 'aria-label': c, 'aria-pressed': String(tr.colour === c), onclick: () => setTrail({colour: c})})))),
          choice(t('pmap.trail.width'), [2, 4, 6].map(v => [v, String(v)]), tr.width, v => setTrail({width: v})),
          choice(t('pmap.trail.style'), TRAIL_STYLES.map(v => [v, t(`pmap.trail.style.${v}`)]), tr.style, v => setTrail({style: v})),
          choice(t('pmap.trail.acc'), [15, 30, 50].map(v => [v, `±${v}`]), tr.maxAcc, v => setTrail({maxAcc: v})),
          h('button', {type: 'button', class: 'button', onclick: () => { trail = []; saveTrail(true); trailSig = ''; drawTrail(); }}, t('pmap.trail.clear')),
        ] : []),
      ] : []),
      h('button', {type: 'button', class: 'button pmap-reset', onclick: () => change({...MAP_DEFAULTS, buttons: {...MAP_DEFAULTS.buttons}, trail: {...MAP_DEFAULTS.trail}, grid: {...MAP_DEFAULTS.grid}})}, t('pmap.reset')));
  }

  // D-063: the trail — kept on this phone only; the scenarist may forbid it (quest.settings.trail === false)
  // the quest's word (settings) and the scenario's word now (trailOff): only the drawing — the trail keeps recording
  const trailAllowed = () => quest?.settings?.trail !== false;
  const trailShown = () => trailAllowed() && lastView?.map?.trail !== false;
  // D-065: a button the player chose and the scenario does not hide now
  const buttonOn = k => settings.buttons[k] && lastView?.map?.buttons?.[k] !== false && !(lastView?.map?.off && ['me', 'fit'].includes(k));
  function saveTrail(now = false) {
    if (!now && trail.length - trailSaved < 10) return;
    trailSaved = trail.length;
    try { storage?.setItem(trailKey, JSON.stringify(trail)); } catch {}
  }
  function drawTrail() {
    const tr = settings.trail;
    const on = tr.on && trailShown();
    const sig = on ? `${trail.length}|${Math.floor(lastAt / 10000)}|${JSON.stringify(tr)}` : 'off';
    if (sig === trailSig) return;
    trailSig = sig;
    trailLayer.clearLayers();
    if (!on) return;
    const w = tr.width;
    const dash = {solid: null, dashed: `${w * 3} ${w * 2}`, dotted: `1 ${w * 2}`}[tr.style] ?? null;
    const gapDash = tr.style === 'solid' ? `${w * 1.5} ${w * 2}` : `1 ${w * 4}`;
    for (const sg of trailSegments(trail, lastAt, {tailMs: tr.tail * 60000, maxAcc: tr.maxAcc, fade: tr.fade})) {
      L.polyline([[sg.a.lat, sg.a.lon], [sg.b.lat, sg.b.lon]], {pane: 'pmap-zones', color: tr.colour, weight: w, opacity: sg.opacity,
        dashArray: sg.gap ? gapDash : dash, lineCap: tr.style === 'dotted' ? 'round' : 'butt', interactive: false}).addTo(trailLayer);
    }
  }

  // D-063: the goal in focus (D-057) when its place is on the player's map — for «Я и цель» and the edge arrow
  function focusPlace() {
    const id = goalsOf(lastView).focus?.id;
    if (!id) return null;
    const p = playerPlaces(quest, lastView, null).find(x => x.id === id);
    return Number.isFinite(p?.place?.lat) ? p : null;
  }
  function drawEdge() {
    const goal = buttonOn('edge') && !lastView?.map?.off ? focusPlace() : null;
    if (!goal || !map._loaded) { edge.hidden = true; return; }
    const ll = L.latLng(goal.place.lat, goal.place.lon);
    if (map.getBounds().pad(-0.05).contains(ll)) { edge.hidden = true; return; }
    const size = map.getSize();
    const c = {x: size.x / 2, y: size.y / 2};
    const pt = map.latLngToContainerPoint(ll);
    const dx = pt.x - c.x, dy = pt.y - c.y;
    const m = 26; // keep it inside the map, off the corners
    const k = Math.min(Math.abs((size.x / 2 - m) / (dx || 1e-9)), Math.abs((size.y / 2 - m) / (dy || 1e-9)));
    edge.style.left = `${c.x + dx * k}px`;
    edge.style.top = `${c.y + dy * k}px`;
    edge.firstChild.style.transform = `rotate(${Math.atan2(dy, dx) * 180 / Math.PI}deg)`;
    const d = fix ? goalDistance(goal.place, fix) : null;
    edge.lastChild.textContent = d === null ? (goal.title || '') : t('pmap.edge-m', Math.round(d));
    edge.title = goal.title || '';
    edge.hidden = false;
  }

  // The player's marker (owner 2026-12-14): the facing as a nose (as before D-063), the beam of Google / Apple Maps or a
  // thin line — his choice in ⚙️, with the colour; grey and without facing when the GPS fix is old.
  function meIcon() {
    const s = Math.round(28 * SIZES[settings.size]);
    const box = Math.round(s * 2.6);
    const stale = isStale();
    const c = ME_COLOURS[settings.colour] || ME_COLOURS.blue;
    const rot = `transform:rotate(${Math.round(heading)}deg)`;
    const r = 50 * s / box; // the dot's radius in the 100-unit box
    const facing = stale ? '' : settings.dir === 'beam'
      ? `<svg class="pmap-beam" viewBox="-50 -50 100 100" style="${rot}"><defs><radialGradient id="pmb" cx="0" cy="0" r="50" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><path d="M0 0 L-22 -45 A50 50 0 0 1 22 -45 Z" fill="url(#pmb)"/></svg>`
      : settings.dir === 'line'
        ? `<svg class="pmap-beam" viewBox="-50 -50 100 100" style="${rot}"><line x1="0" y1="${-r}" x2="0" y2="-48" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/></svg>`
        : `<svg class="pmap-beam" viewBox="-50 -50 100 100" style="${rot}"><path d="M0 ${-(r + 9).toFixed(1)} L${(r * 0.55).toFixed(1)} ${-(r * 0.75).toFixed(1)} L${-(r * 0.55).toFixed(1)} ${-(r * 0.75).toFixed(1)} Z" fill="${c}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    return L.divIcon({className: '', iconSize: [box, box], iconAnchor: [box / 2, box / 2],
      html: `<div class="pmap-me-wrap${stale ? ' is-stale' : ''}" style="width:${box}px;height:${box}px">${facing}`
        + `<div class="pmap-me" style="width:${s}px;height:${s}px;background:${stale ? '' : c};box-shadow:0 0 0 1px ${c}, 0 2px 6px rgba(0,0,0,.35)"></div></div>`});
  }
  const STALE_MS = 30000;
  const isStale = () => Boolean(fix && Number.isFinite(fix.at) && lastAt - fix.at > STALE_MS);

  function centre(force = false) {
    if (!fix) return;
    if (force || follow) map.setView([fix.lat, fix.lon], force ? Math.max(map.getZoom(), 17) : map.getZoom(), {animate: false});
  }

  // D-055: a place in range — a large badge with its emoji, a pulsing ring and «нажми»; out of range — an invisible
  // tap target over its label (the label itself is drawn by the text layer). The game never switches the tab itself.
  function drawSpots(list) {
    spots.clearLayers();
    readySpots = list.filter(sp => sp.ready && Number.isFinite(sp.place?.lat));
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
    if (sp.here) { say(t('pmap.spot.here', sp.title || sp.icon)); return; }
    const d = fix ? goalDistance(sp.place, fix) : null;
    say(d === null ? t('pmap.spot.no-gps') : d >= 1 ? t('pmap.spot.closer', sp.title || sp.icon, Math.round(d)) : t('pmap.spot.almost', sp.title || sp.icon));
  }
  function say(text) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  function drawPlaces(view, state) {
    // D-057: the goal in focus is bright, the other open goals are muted (the tracked quest of Witcher 3 / RDR2)
    const focusId = goalsOf(view).focus?.id ?? null;
    const list = playerPlaces(quest, view, state).map(p => (p.status === 'active' && p.id !== focusId ? {...p, status: 'other'} : p));
    const spotList = spotsOf(view, list.filter(p => p.status !== 'done').map(p => p.id));
    const sig = JSON.stringify([spotList.map(x => [x.key, x.ready, x.place.lat, x.place.lon]), settings.size, list.map(p => [p.id, p.status]), (view?.onMap || []).map(i => i.id + i.at), (view?.zones || []).map(z => [z.id, z.inside, z.state, z.locked]), (view?.chars || []).map(c => [c.id, c.near, c.place?.lat, c.place?.lon]), view?.nav?.marker ?? null, view?.nav?.sectors?.cells ?? null, settings.grid.on]);
    if (sig === placesSig) return;
    placesSig = sig;
    zones.clearLayers();
    // owner 2026-12-14 (field test 3): a tap on any visible zone says how far it is, as for characters — zones without
    // an invitation get a quiet tap target too (not a badge: nothing to press there)
    const tapOnly = (view?.zones || []).filter(z => !spotList.some(x => x.key === `zone:${z.id}`) && Number.isFinite(z.place?.lat))
      .map(z => ({key: `zone:${z.id}`, icon: '📍', title: z.title || '', place: z.place, ready: false, here: z.inside}));
    const allSpots = [...spotList, ...tapOnly];
    drawSpots(allSpots);
    // owner 2026-12-14 (field test 4): the whole place answers a tap — its shape and its GPS margin, not only the centre
    // (the hit area is the object itself, as map apps do; an invisible filled copy over the dashed margin)
    const tapOf = key => { const sp = allSpots.find(x => x.key === key); return sp ? () => (sp.ready ? onOpenNow(sp) : closer(sp)) : null; };
    const hitArea = (place, tap) => {
      if (!tap) return;
      const hit = {pane: 'pmap-zones', stroke: false, fill: true, fillOpacity: 0, interactive: true, bubblingMouseEvents: false};
      const shapes = placeShapes(place);
      const f = shapes.find(x => x.role === 'margin') || shapes[0];
      if (!f) return;
      const layer = f.kind === 'circle' ? L.circle(f.centre, {...hit, radius: f.radiusM})
        : f.kind === 'polygon' ? L.polygon(f.rings, hit) : f.role === 'margin' ? L.polygon(f.path, hit) : null;
      layer?.on('click', tap).addTo(zones);
    };
    // one way to draw a place and its GPS margin (dashed: where «inside» starts) — tasks, zones and characters alike
    const drawPlace = (place, opts, tap = null) => {
      hitArea(place, tap);
      const edge = {pane: 'pmap-zones', color: opts.color, weight: 1.5, opacity: 0.9, fill: false, dashArray: '4 6', interactive: false};
      for (const f of placeShapes(place)) {
        const o = f.role === 'margin' ? edge : opts;
        if (f.kind === 'polygon') L.polygon(f.rings, o).addTo(zones);
        else if (f.kind === 'line') L.polyline(f.path, f.role === 'place' ? {...o, weight: o.weight + 3} : o).addTo(zones);
        else L.circle(f.centre, {...o, radius: f.radiusM}).addTo(zones);
      }
    };
    for (const p of list) {
      const c = COLOR[p.status];
      drawPlace(p.place, {pane: 'pmap-zones', color: c, weight: p.status === 'active' ? 3 : 1.5, fillColor: c, fillOpacity: p.status === 'active' ? 0.18 : 0.08, interactive: false}, tapOf(`task:${p.id}`));
    }
    // K3: zones the organizer made visible. D-049: the colour tells the state — outside blue, inside green, being
    // explored yellow, explored green, locked red; a thin dashed line shows the margin the GPS gets (where «inside» starts)
    for (const z of view?.zones || []) {
      const c = zoneColour(z);
      drawPlace(z.place, {pane: 'pmap-zones', color: c, weight: z.inside ? 3 : 1.5, fillColor: c, fillOpacity: z.inside || z.state === 'done' ? 0.22 : 0.1, dashArray: z.inside ? null : '6 4', interactive: false}, tapOf(`zone:${z.id}`));
    }
    // K4: the characters' places (owner 2026-12-13: as in the lab — crimson, the place and its GPS margin; thicker inside)
    for (const ch of view?.chars || []) {
      if (!Number.isFinite(ch.place?.lat) && !byContour(ch.place)) continue;
      drawPlace(ch.place, {pane: 'pmap-zones', color: CHAR_COLOUR, weight: ch.near ? 3 : 1.5, fillColor: '#e64980', fillOpacity: ch.near ? 0.18 : 0.08, interactive: false}, tapOf(`char:${ch.id}`));
    }
    // navigation (owner 2026-12-06): the goal's marker — a ring «примерно» (the goal is somewhere inside) or a 🎯 label
    const mk = view?.nav?.marker;
    if (mk && !mk.exact) L.circle([mk.lat, mk.lon], {pane: 'pmap-zones', radius: mk.radiusM, color: '#f08c2e', weight: 2, dashArray: '4 6', fillColor: '#f5b13d', fillOpacity: 0.12, interactive: false}).addTo(zones);
    // the goal's name once (owner 2026-12-31: «Тайник «Ржавый»» twice — the goal's label and the zone's own, a few metres
    // apart): a target zone that has its label shows the 🎯 on it, no second label
    // D-115: a search area — its Geohash sectors lit, each with its sector name; the goal itself stays hidden
    const sectors = view?.nav?.sectors?.cells || [];
    const sectorTexts = [];
    for (const cell of sectors) {
      const b = Geohash.bounds(cell);
      L.rectangle([[b.sw.lat, b.sw.lon], [b.ne.lat, b.ne.lon]], {pane: 'pmap-zones', color: '#f08c2e', weight: 2, dashArray: '6 4', fillColor: '#f5b13d', fillOpacity: 0.14, interactive: false, className: 'qg-sector'}).addTo(zones);
      // the grid names the cells itself when it is on: one name per cell, never two (D-112)
      if (!settings.grid.on) sectorTexts.push({kind: 'label', text: cell.slice(SECTOR_SHEET), at: [(b.sw.lat + b.ne.lat) / 2, (b.sw.lon + b.ne.lon) / 2]});
    }
    const goalZone = !sectors.length && (view?.zones || []).find(z => z.id === view?.nav?.target && z.title);
    const goal = mk && !goalZone ? [{kind: 'label', text: view.nav.title, icon: '🎯', at: [mk.lat, mk.lon]}] : [];
    // the current tasks' titles go with the game texts: always shown, never hidden behind real names
    // K2: things lying at steps' places show with their emoji (always, like the scenario's own labels)
    const things = (view?.onMap || []).map(i => ({kind: 'label', text: i.title, icon: i.icon, at: [i.place.lat, i.place.lon]}));
    // K4: characters — their emoji and name where they stand
    const people = (view?.chars || []).filter(c => Number.isFinite(c.place?.lat)).map(c => ({kind: 'label', text: c.title, icon: c.icon, at: [c.place.lat, c.place.lon]}));
    texts.setGame(mergeLabels([...gameBase, ...goal, ...sectorTexts, ...teamTexts, ...things, ...people, ...(view?.zones || []).filter(z => z.title).map(z => ({kind: 'label', text: z.title, ...(z === goalZone ? {icon: '🎯'} : {}), at: [z.place.lat, z.place.lon]})),
      ...list.filter(p => p.status !== 'done' && p.title)
      .map(p => ({kind: 'label', text: p.title, at: [p.place.lat, p.place.lon]}))]));
  }

  apply();
  const first = quest?.nodes?.find(n => Number.isFinite(n.place?.lat))?.place;
  map.setView(first ? [first.lat, first.lon] : [50.98, 11.03], 17); // until the first GPS fix

  return {
    /** «Ко мне»: follow the player again. */
    me() { const was = follow; follow = true; centre(true); if (!was) onFollow(true); },
    /** ⚙️: open / close the settings of the map (D-063). */
    toggleLayers() { panel.hidden = !panel.hidden; renderPanel(); return !panel.hidden; },
    /** «Я и цель» (D-063): the player and the goal in focus on one screen; false when there is no goal on the map. */
    fit() {
      const goal = focusPlace();
      if (!goal) { say(t('pmap.fit-none')); return false; }
      const pts = [[goal.place.lat, goal.place.lon], ...(fix ? [[fix.lat, fix.lon]] : [])];
      if (follow) { follow = false; onFollow(false); }
      map.fitBounds(L.latLngBounds(pts), {padding: [48, 48], maxZoom: 18, animate: false});
      return true;
    },
    /** «Показать на карте» (D-112): the player and this zone / character on one screen; false when it is not on the map. */
    show(id) {
      const p = playerPlaces(quest, lastView, null).find(x => x.id === id);
      if (!Number.isFinite(p?.place?.lat)) return false;
      const pts = [[p.place.lat, p.place.lon], ...(fix ? [[fix.lat, fix.lon]] : [])];
      if (follow) { follow = false; onFollow(false); }
      map.fitBounds(L.latLngBounds(pts), {padding: [48, 48], maxZoom: 18, animate: false});
      return true;
    },
    /** The buttons the player chose to see (D-063). */
    buttons: () => Object.fromEntries(MAP_BUTTONS.map(k => [k, buttonOn(k)])),
    following: () => follow,
    /** ✏️ «Пометки» (D-100): open / close the drawing bar; while it is open the map stays where the player put it. */
    async marks() {
      if (!myMarks) return false;
      if (follow) { follow = false; clearTimeout(refollowTimer); onFollow(false); }
      const on = await myMarks.toggle();
      if (!on) armRefollow();
      return on;
    },
    marksOpen: () => Boolean(myMarks?.isOpen()),
    hasMarks: () => Boolean(myMarks),
    layersOpen: () => !panel.hidden,
    /** view — engine viewOf; state — the player's state; gps — {lat, lon, accuracy} or null; dir — heading in degrees. */
    update({view, state, gps, dir = 0, team = null, now = Date.now()}) {
      const restrict = JSON.stringify(view?.map ?? null);
      lastView = view; lastAt = now;
      if (restrict !== mapSig) { mapSig = restrict; apply(); renderPanel(); onSettings(settings); } // D-065: the scenario changed the map
      if (settings.grid.on && screenTheme() !== gridTheme) { gridTheme = screenTheme(); grid.redraw(); } // the theme turned (sunset, red night)
      fog.set(state?.fog);
      drawTeam(team);
      drawPlaces(view, state);
      if (gps) {
        if (settings.trail.on && trailAllowed() && Number.isFinite(gps.at)) { const before = trail.length; trail = addPoint(trail, gps); if (trail.length !== before) saveTrail(); }
        const wasStale = isStale();
        fix = gps; heading = dir;
        if (!me) {
          acc = L.circle([gps.lat, gps.lon], {radius: gps.accuracy || 5, color: '#1c7ed6', weight: 1, fillColor: '#1c7ed6', fillOpacity: 0.12, interactive: false}).addTo(map);
          me = L.marker([gps.lat, gps.lon], {icon: meIcon(), interactive: false, keyboard: false, zIndexOffset: 1000}).addTo(map);
          centre(true);
        } else {
          acc.setLatLng([gps.lat, gps.lon]).setRadius(gps.accuracy || 5);
          me.setLatLng([gps.lat, gps.lon]);
          if (me._qgDir !== Math.round(heading) || wasStale !== isStale()) { me._qgDir = Math.round(heading); me.setIcon(meIcon()); }
          centre();
        }
      } else if (me && fix && isStale() !== me._qgStale) me.setIcon(meIcon());
      if (me) me._qgStale = isStale();
      drawTrail();
      drawEdge();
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
    destroy() { saveTrail(true); clearTimeout(refollowTimer); map.remove(); host.textContent = ''; },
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

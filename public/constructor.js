// Quest constructor, G1 step 2.3 — made for a computer: task list | map | properties (owner decision 2026-11-18).
// The screen edits the quest only through public/quest/edit.js and checks it with public/quest/format.js,
// so what is saved is always the engine's own format. The map is Leaflet with OpenStreetMap tiles.
import {t, issueText} from './i18n.js';
import {inspectScript, runScript, scriptFunctions, scriptSession, SCRIPT_EVENTS, SCRIPT_ACTIONS} from './engine/script.js';
import {validateQuest, toV2, RADIUS_PRESETS, DEFAULTS, LIMITS, ZONE_DEFAULTS} from './quest/format.js';
import {revisionOf} from './quest/revision.js';
import * as E from './quest/edit.js';
import {removeQuest, canDelete} from './quest/remove.js';
import {byContour, zoneRadius} from './engine/arrival.js';
import {contourPlace, circlePlace, drawnArea, drawnCircle, placeAtPoint} from './editor/place.js';
import {zonePieces, zoneOutline} from './engine/shape.js';
import {record, errorData} from './diagnostics.js';
import {createObjectLayer, OBJECTS_MIN_ZOOM} from './map/layer.js';
import {createAreaSource} from './map/areas.js';
import {connectedIds, withArea, bboxKm2, searchAreas, AREA_LIMIT} from './map/areaset.js';
import {titleText, typeText, detailsText} from './map/labels.js';
import {realTexts, gameTexts} from './map/text.js';
import {createTextLayer} from './map/textlayer.js';
import {loadBlockly, BLOCKLY} from './editor/editor.js';
import {mountLogic} from './editor/logic.js';
import {buildReport, reportMarkdown, logicFindings} from './editor/analyze.js';
import {runRobot} from './editor/robot-run.js';
import {snapshotText} from './editor/snapshot.js';
import {mountCodeEditor} from './editor/code-editor.js';
import {renderReport} from './editor/report-view.js';
import {displayVersion} from './version.js';
import {pic} from './ui/emoji.js';
import {compileDialog, openDialog, dialogFunctions, DIALOG_API} from './engine/dialog.js';
import {decorateHelp} from './help.js';
import {withBuild} from './lab/report.js';
import {HUD_SOURCES, HUD_SHOWS, HUD_LIMITS} from './engine/hud.js';
import {newGame, viewOf, zoneCard, COMMAND_REASON_LIMIT} from './engine/game.js';
import {hudBar, nearCard} from './player/screen.js';
import {syncMinigame} from './player/minigame.js';
import {MINIGAMES, MINIGAME_COLOURS, LEAVE_MODES, LEAVE_LIMITS} from './engine/minigames.js';
import {sizeText} from './map/osm.js';
import {verdictOf, bboxOf, freezeOk, sizeText as bytesText, withOrder, ORDER_DONE, ORDER_LIMITS} from './map/order.js';
import {normalizeStack, moveLayer, setLayer, zIndexes, taskLayer, isTaskLayer} from './map/stack.js';
import {BASEMAPS, allowedBasemaps} from './map/basemaps.js';
import {SKINS, deviceOf, DEVICE_MAX} from './player/skin.js';
import {createGridLayer, GRID_PRESETS} from './player/grid.js';
import {createOfmLoader, OFM_MIN_VIEW_ZOOM, OFM_CREDIT} from './map/ofm.js';
import {accepted, accept, AGREEMENT_BOXES} from './agreements.js';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
// Pins share a pane with the shapes of their layer (one layer = one row of the layer panel). Leaflet gives a marker the
// CSS z-index of its pixel row (to stack markers north-to-south); north of where the view was first set that number
// is negative and the pin slips under the shapes' SVG: a press on the pin catches the zone's circle and pans the map
// (owner's video 2026-12-12). zIndexOffset (Leaflet's own option) keeps every pin above the shapes.
const PIN_Z = 1000000;
const START_VIEW = {lat: 50.98, lon: 11.03, zoom: 12}; // Erfurt, Thuringia — where the field tests are
const SAVE_DELAY_MS = 1000;
const LAYERS_KEY = 'quest-game.layers.'; // + quest id. Per-viewer convenience only: the organizer's layer panel

function loadStack(questId) {
  try { return JSON.parse(localStorage.getItem(LAYERS_KEY + questId) || 'null'); } catch { return null; }
}
function saveStack(questId, stack) {
  try { localStorage.setItem(LAYERS_KEY + questId, JSON.stringify(stack)); } catch {}
}

let leafletPromise = null;
export function loadLeaflet() {
  if (!document.querySelector('link[data-leaflet]')) {
    const link = Object.assign(document.createElement('link'), {rel: 'stylesheet', href: `${LEAFLET}leaflet.css`});
    link.dataset.leaflet = '1';
    document.head.append(link);
  }
  // The classic build (window.L), not the ES module: Leaflet plugins (Geoman, TextPath, Decorator…) extend the global L.
  leafletPromise ??= loadScript(`${LEAFLET}leaflet.js`).then(() => window.L);
  return leafletPromise;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = Object.assign(document.createElement('script'), {src, async: true});
    el.onload = resolve; el.onerror = () => reject(new Error(`script ${src}`));
    document.head.append(el);
  });
}

// K3.2 map helpers, vendored (public/vendor/leaflet-plugins, licences there): full screen, an overview map in the
// corner, arrows along the route, text along lines. Optional — the map works without them.
const PLUGINS = ['fullscreen', 'minimap', 'polyline-decorator', 'textpath'];
let pluginsPromise = null;
export function loadMapPlugins() {
  for (const css of ['fullscreen', 'minimap']) {
    if (document.querySelector(`link[data-plugin="${css}"]`)) continue;
    const link = Object.assign(document.createElement('link'), {rel: 'stylesheet', href: `/vendor/leaflet-plugins/${css}.css`});
    link.dataset.plugin = css;
    document.head.append(link);
  }
  pluginsPromise ??= loadLeaflet().then(() => Promise.all(PLUGINS.map(f => loadScript(`/vendor/leaflet-plugins/${f}.js`).catch(() => null))));
  return pluginsPromise;
}

// K3.2 drawing tools: Leaflet-Geoman free (MIT; docs/LIBRARIES.md). Optional — without it the studio works as before.
export const GEOMAN = 'https://unpkg.com/@geoman-io/leaflet-geoman-free@2.17.0/dist/';
let geomanPromise = null;
export function loadGeoman() {
  if (!document.querySelector('link[data-geoman]')) {
    const link = Object.assign(document.createElement('link'), {rel: 'stylesheet', href: `${GEOMAN}leaflet-geoman.css`});
    link.dataset.geoman = '1';
    document.head.append(link);
  }
  geomanPromise ??= loadLeaflet().then(() => loadScript(`${GEOMAN}leaflet-geoman.js`)).then(() => Boolean(window.L?.PM));
  return geomanPromise;
}

// Tiny element builder: h('div', {class: 'x', onclick: fn}, 'text', child)
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v; // a property: the attribute does nothing for <textarea>
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

export function constructorView(root, {ensureCloud, leaflet = loadLeaflet, areaSource = createAreaSource()} = {}) {
  let cloud = null;
  let quest = null;
  let selected = null;
  let saveTimer = null;
  let saving = Promise.resolve();
  let dirty = false;
  let L = null;
  let map = null;
  let fitted = false;
  let stack = [];           // layer panel, top first (public/map/stack.js)
  let gridLayer = null;     // D-105: the Geohash grid
  let drawn = [];           // task and route shapes currently on the map
  let geoman = false;       // K3.2 drawing tools loaded
  let plugins = false;      // K3.2 map helpers (arrows, text along lines) loaded
  let editing = null;       // «zone:<id>» / «char:<id>» / <task id> — the object whose form is being edited on the map
  const panes = {};         // layer id → {pane name, svg renderer}
  // Object map (owner decisions 2026-11-19): the organizer sees the truth; every object of the area is clickable.
  let osmTiles = null;
  let objects = null;       // object layer (public/map/layer.js)
  let ofm = null, ofmLoader = null, ofmState = ''; // D-066: OpenFreeMap objects of the planet (experiment)
  let texts = null;         // names and labels on the map (public/map/textlayer.js)
  let world = null;         // {byKey, relations, count} of all loaded areas
  let areas = [];           // Broker full-map areas connected to the quest [{id, name, bbox}] (менеджер участков)
  let catalog = [];         // every area Broker has published — metadata only
  let areaInfo = new Map(); // id → {count, dataTimestamp} of a loaded area
  let areaQuery = '';
  let drawingNow = false, drawnAt = 0; // Geoman drawing: map clicks belong to the tool
  let areaMark = null;      // the outline of an area shown on the map
  const hiddenKey = () => `qg.areaHidden.${quest?.id}`;
  const hiddenAreas = () => { try { return new Set(JSON.parse(localStorage.getItem(hiddenKey()) || '[]')); } catch { return new Set(); } };
  const setHidden = (id, hide) => { const s = hiddenAreas(); if (hide) s.add(id); else s.delete(id); try { localStorage.setItem(hiddenKey(), JSON.stringify([...s])); } catch {} };
  let areaState = 'idle';   // idle | loading | ready | none | error
  let areaError = '';
  let picked = null;        // {o, latlng}: object whose card is open
  // The studio (owner «да» 2026-11-29): tabs «Карта / Логика / Код JS», one «▶ Играть», the «Проблемы» panel.
  let tab = 'map';
  let logic = null;         // the Blockly tab (public/editor/logic.js), made on first opening
  let report = null;        // the last build report shown in «Проблемы» (null → the validator's issues)

  const ui = {};

  function build() {
    root.textContent = '';
    ui.title = h('input', {class: 'ed-title', 'aria-label': t('ed.quest-title'), maxlength: String(LIMITS.title),
      oninput: e => apply(E.setTitle(quest, e.target.value))});
    ui.save = h('span', {class: 'ed-save', role: 'status', 'aria-live': 'polite'});
    ui.list = h('div', {class: 'ed-acts'}); // Free Play stage 2: activities, each with its tasks and finish
    ui.settings = h('button', {type: 'button', class: 'ed-finish ed-settings', onclick: () => select('settings')});
    ui.areaBtn = h('button', {type: 'button', class: 'ed-finish ed-settings', onclick: () => select('area')});
    ui.hint = h('div', {class: 'ed-hint'});
    ui.mapBox = h('div', {class: 'ed-map', 'aria-label': t('ed.map')});
    ui.logicBox = h('div', {class: 'ed-logic', hidden: true});
    ui.codeBox = h('div', {class: 'ed-codetab', hidden: true});
    ui.vars = h('button', {type: 'button', class: 'ed-finish ed-settings', onclick: () => select('vars')});
    ui.hud = h('button', {type: 'button', class: 'ed-finish ed-settings', onclick: () => select('hud')});
    ui.minis = h('button', {type: 'button', class: 'ed-finish ed-settings', onclick: () => select('minis')});
    ui.items = h('ol', {class: 'ed-tasks ed-items'});
    ui.zones = h('ol', {class: 'ed-tasks ed-items'});
    ui.chars = h('ol', {class: 'ed-tasks ed-items'});
    ui.issues = h('div', {class: 'ed-issues'});
    ui.props = h('div', {class: 'ed-props'});
    root.append(
      h('header', {class: 'ed-bar'},
        h('a', {class: 'ed-back', href: '#organizer'}, t('ed.back')),
        ui.title,
        h('span', {class: 'ed-status'}, t('status.draft')),
        ui.save,
        ui.tabs = h('div', {class: 'ed-tabs', role: 'tablist', 'aria-label': t('ed.tabs')},
          ['map', 'logic', 'code'].map(k => h('button', {type: 'button', role: 'tab', 'data-tab': k, onclick: () => setTab(k)}, t(`ed.tab.${k}`)))),
        h('button', {type: 'button', class: 'button primary', onclick: () => play()}, t('ed.play')),
        h('button', {type: 'button', class: 'button', title: t('ed.copy-all-hint'), 'aria-label': t('ed.copy-all-hint'), onclick: () => copyForScenarist()}, t('ed.copy-all')),
        ui.party = h('button', {type: 'button', class: 'button ed-party-btn', title: t('ed.party.hint'), 'aria-label': t('ed.party.hint'), onclick: () => partyDialog()}, t('ed.party')),
        h('a', {class: 'ed-help-link', href: '#help', target: '_blank', rel: 'noopener', title: t('help.title')}, t('help.short'))),
      h('div', {class: 'ed-narrow'}, t('ed.narrow')),
      h('div', {class: 'ed-body'},
        h('nav', {class: 'ed-left', 'aria-label': t('ed.tasks')},
          ui.settings,
          ui.areaBtn,
          ui.vars,
          ui.hud,
          ui.minis,
          // Free Play (owner 2026-12-05): the world first — zones, characters, items; the line of tasks is optional
          h('h2', {}, t('ed.zones')),
          ui.zones,
          h('button', {type: 'button', class: 'ed-add', onclick: () => addZone()}, t('ed.zone.add')),
          h('h2', {}, t('ed.chars')),
          ui.chars,
          h('button', {type: 'button', class: 'ed-add', onclick: () => addChar()}, t('ed.char.add')),
          h('h2', {}, t('ed.items')),
          ui.items,
          h('button', {type: 'button', class: 'ed-add', onclick: () => addClass()}, t('ed.item.add')),
          h('h2', {}, t('ed.acts')),
          h('p', {class: 'ed-note'}, t('ed.acts-note')),
          ui.list,
          h('button', {type: 'button', class: 'ed-add', onclick: () => addActivity()}, t('ed.act.add')),
          h('p', {class: 'ed-note'}, t('ed.order-note'))),
        h('section', {class: 'ed-center'}, ui.hint, ui.mapBox, ui.logicBox, ui.codeBox, ui.issues),
        h('aside', {class: 'ed-right', 'aria-label': t('ed.props')}, ui.props)));
  }

  // --- state changes ---------------------------------------------------------------------------------------------
  function apply(next, {props = false} = {}) {
    quest = next;
    dirty = true;
    report = null;
    guarded('list', renderList); guarded('issues', renderIssues); guarded('hint', renderHint);
    // the map is not rebuilt under a press: a field committed on blur when the organizer presses a pin of the map would
    // take the pin away under the mouse and the drag would never start (owner's video 2026-12-12) — after the release
    if (pressing) mapStale = true; else guarded('map', renderMap);
    if (props) guarded('props', renderProps);
    showRenderErrors();
    scheduleSave();
    if (quest.settings?.check === 'auto') scheduleAutoCheck();
  }
  // robot «auto»: the whole check a moment after the last change, into the «Проблемы» panel (no jump to the lab)
  let autoTimer = null;
  function scheduleAutoCheck() {
    clearTimeout(autoTimer);
    robotRun?.stop(); // an edit makes a running check stale
    autoTimer = setTimeout(async () => {
      if (!root.isConnected || quest.settings?.check !== 'auto') return;
      const r = await fullReport({robot: true});
      if (r) { report = r; renderIssues(); }
    }, 2500);
  }

  // The robot runs in the background (D-036): the page stays alive, the panel shows the progress and «Стоп».
  // → the report, or null when this run was replaced by a newer one (its result would be stale)
  let robotRun = null, robotGen = 0;
  async function fullReport({robot, logic: withLogic = true}) {
    const code = currentCode();
    const extra = logic ? logic.findings() : [];
    const first = buildReport(quest, code, {extra, robot: false, logic: withLogic});
    if (!robot || first.findings.some(f => f.level === 'error' && f.kind === 'build')) return first;
    robotRun?.stop();
    const gen = ++robotGen;
    const t0 = Date.now();
    const line = h('span', {}, t('ed.robot.running', 0, 0));
    const run = runRobot({...quest, script: {...(quest.script || {}), code}}, {onProgress: n => { line.textContent = t('ed.robot.running', n, Math.round((Date.now() - t0) / 1000)); }});
    robotRun = run;
    ui.issues.textContent = '';
    ui.issues.append(h('p', {class: 'ed-issues-head ed-robot-run'}, line, ' ', h('button', {type: 'button', class: 'button', onclick: () => run.stop()}, t('ed.robot.stop'))));
    try {
      const result = await run.done;
      if (gen !== robotGen) return null;
      return buildReport(quest, code, {extra, robot: true, logic: withLogic, run: result});
    } catch (e) {
      if (gen !== robotGen) return null;
      if (e?.stopped) return buildReport(quest, code, {extra, robot: true, logic: withLogic, stopped: e});
      record('studio.robot', errorData(e));
      return buildReport(quest, code, {extra, robot: false, logic: withLogic});
    } finally { if (robotRun === run) robotRun = null; }
  }

  // An error boundary per part of the screen (as React error boundaries): a failure in the map must not leave the
  // properties panel showing the previous object (owner's video 2026-12-11). The error is kept and shown in the hint.
  // A row of the tree selects on press, as list and tree views do (VS Code explorer, file managers): the field being
  // edited in the panel is committed first (its «change» fires on blur), then the new object is selected. On a click
  // the list may be redrawn by that commit between the press and the release and the click would be lost (owner's
  // video 2026-12-11). The keyboard still selects with Enter / Space (click).
  function pressSelect(key) {
    return e => {
      if (e.button !== 0) return;
      const a = document.activeElement;
      if (a && a !== document.body && ui.props.contains(a)) a.blur();
      if (selected !== key) select(key);
    };
  }
  // A circle follows its pin while it is dragged (live feedback, as every map editor does); the place is saved on drop.
  // A contour stays with its map object; on drop the zone becomes a circle at the new point.
  function followPin(pin, shapes) {
    const live = shapes.filter(Boolean);
    if (live.length) pin.on('drag', () => { const ll = pin.getLatLng(); for (const s of live) s.setLatLng(ll); });
  }
  // A press in the editor (mouse, pen, finger): views that would be rebuilt under it wait for the release.
  let pressing = false, mapStale = false;
  root.addEventListener('pointerdown', () => { pressing = true; }, true);
  // after the release has been handled (Leaflet ends a drag on mouseup, after pointerup): then the deferred map
  const release = () => {
    if (!pressing) return;
    pressing = false;
    setTimeout(() => { if (!pressing && mapStale && root.isConnected) { mapStale = false; guarded('map', renderMap); showRenderErrors(); } }, 0);
  };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  let renderErrors = [];
  function guarded(part, fn) {
    try { fn(); } catch (error) {
      record(`editor.${part}`, errorData(error));
      renderErrors.push(t('ed.render-error', part, String(error?.message || error).slice(0, 160)));
    }
  }
  function showRenderErrors() {
    if (renderErrors.length) ui.hint?.prepend(...renderErrors.map(text => h('p', {class: 'ed-render-error'}, text)));
    renderErrors = [];
  }
  function select(id, {fromBlocks = false} = {}) {
    selected = id;
    if (picked) { picked = null; objects?.select(null); }
    guarded('list', renderList); guarded('map', renderMap); guarded('props', renderProps); guarded('hint', renderHint); showRenderErrors();
    if (!fromBlocks && tab === 'logic' && logic && task(id)) logic.showStep(id);
  }

  // The activity new tasks go to: the one being edited, else the last used, else the first; none → a new one.
  let lastAct = null;
  function currentAct() {
    const key = String(selected ?? '');
    const id = key.startsWith('act:') || key.startsWith('end:') ? key.slice(4) : task(selected)?.activity ?? lastAct;
    const acts = E.activitiesOf(quest);
    return acts.some(a => a.id === id) ? id : acts[0]?.id ?? null;
  }
  // place: a point {lat, lon} or a whole place (a contour of a map object)
  function addTask(point, act = currentAct(), place = null) {
    let q = quest;
    if (!act) { const r = E.addActivity(q, t('ed.act.default', E.activitiesOf(q).length + 1)); q = r.quest; act = r.id; }
    const r = E.addTask(q, point, act);
    selected = r.id; lastAct = act;
    apply(place ? E.updateTask(r.quest, r.id, {place}) : r.quest, {props: true});
  }
  // Free Play (owner 2026-12-06): a click on the map — or on a map object — asks what to put there
  // a form first, then what it is (owner 2026-12-06): a click → a circle, an object's contour, or a drawn form → the menu;
  // with an object selected the first choice puts the new form on it
  function placeMenu(latlng, contour = null, drawn = false) {
    const point = {lat: E.round(latlng.lat), lon: E.round(latlng.lng)};
    const close = () => map.closePopup();
    const at = contour || {kind: 'circle', ...point};
    const acts = E.activitiesOf(quest);
    const owner = formOwner();
    const box = h('div', {class: 'ed-place-menu'},
      h('b', {}, drawn ? t('ed.menu.title-drawn') : contour ? t('ed.menu.title-contour') : t('ed.menu.title')),
      owner && contour ? h('button', {type: 'button', class: 'button primary', onclick: () => { close(); owner.set({...owner.place, ...contour}); }}, t('ed.menu.replace', owner.title)) : null,
      // the selected zone / character / task moves here as a circle (its radius kept) — the point twin of «по контуру»
      owner && !contour ? h('button', {type: 'button', class: 'button primary', onclick: () => { close(); owner.set(placeAtPoint(owner.place, point)); }}, t('ed.menu.move-here', owner.title)) : null,
      h('button', {type: 'button', class: 'button', onclick: () => { close(); addZone({...at}); }}, t('ed.menu.zone')),
      h('button', {type: 'button', class: 'button', onclick: () => { close(); addChar(point, contour ? {...contour} : null); }}, t('ed.menu.char')),
      h('button', {type: 'button', class: 'button', onclick: e => { e.stopPropagation(); classMenu(latlng, at); }}, t('ed.menu.item')),
      h('button', {type: 'button', class: 'button', onclick: () => { close(); apply(E.setSettings(quest, {labStart: point}), {props: true}); }}, t('ed.menu.lab-start')),
      ...(acts.length ? acts : [{id: null, title: t('ed.act.default', 1)}]).slice(0, 6).map(a =>
        h('button', {type: 'button', class: 'button', onclick: () => { close(); addTask(point, a.id, contour ? {...contour} : null); }},
          t('ed.menu.task', a.title || a.id))));
    window.L.popup({className: 'ed-place-popup', closeButton: true, maxWidth: 260}).setLatLng(latlng).setContent(box).openOn(map);
  }
  /** The selected object that has a place (a zone, a character, a task): {title, place, set(place)} or null. */
  function formOwner() {
    const key = String(selected ?? '');
    if (key.startsWith('zone:')) { const z = (quest.zones || []).find(x => `zone:${x.id}` === key); return z ? {title: z.title || z.id, place: z.place, set: place => updateZone(z.id, {place})} : null; }
    if (key.startsWith('char:')) { const c = (quest.characters || []).find(x => `char:${x.id}` === key); return c ? {title: c.title || c.id, place: c.place, set: place => updateChar(c.id, {place})} : null; }
    const tk = task(key);
    return tk && hasPoint(tk) ? {title: tk.title || t('ed.untitled'), place: tk.place, set: place => apply(E.updateTask(quest, tk.id, {place}), {props: true})} : null;
  }
  // «Предмет здесь» (item classes, 2026-12-06): which class — or a new one; the thing lies in a small zone of its own
  function classMenu(latlng, at) {
    const close = () => map.closePopup();
    const box = h('div', {class: 'ed-place-menu'}, h('b', {}, t('ed.menu.item-class')),
      ...itemClasses().slice(0, 10).map(c => h('button', {type: 'button', class: 'button', onclick: () => { close(); addItemAt(at, c.id); }}, `${c.icon || '📦'} ${c.title || c.id}`)),
      h('button', {type: 'button', class: 'button', onclick: () => { close(); addItemAt(at, null); }}, t('ed.menu.item-new-class')));
    window.L.popup({className: 'ed-place-popup', closeButton: true, maxWidth: 260}).setLatLng(latlng).setContent(box).openOn(map);
  }
  function addItemAt(place, cls) {
    const zones = quest.zones || [];
    let q = quest;
    if (!cls) { const r = newClass(q); q = r.quest; cls = r.id; }
    let z = zones.length + 1; while (zones.some(x => x.id === `zone${z}`)) z++;
    const r = newInstance(q, cls, null);
    const title = itemTitleOf(r.quest, r.id);
    const zone = {id: `zone${z}`, title: t('ed.menu.item-zone', title), place: {...ZONE_DEFAULTS, radiusM: 15, ...place}};
    const items = r.quest.items.map(i => (i.id === r.id ? {...i, start: {where: 'step', step: zone.id}} : i));
    selected = `item:${r.id}`;
    apply({...r.quest, zones: [...zones, zone], items}, {props: true});
  }
  // Which scenario a running game plays (owner 2026-12-14, field test 2: a phone played yesterday's copy, nobody saw it).
  // As «Save» and «Publish» of Roblox Studio / content builds: the editor saves drafts; a game plays a published copy with
  // a revision (a content hash). «Отправлять правки автоматически» (on by default) publishes after every save; off —
  // the game keeps the version the scenarist chose until he sends another. The toolbar button says how things stand.
  const partyKey = () => `qg.party.${quest.id}`;
  const autoKey = () => `qg.party.auto.${quest.id}`;
  const partyCode = () => { try { return localStorage.getItem(partyKey()); } catch { return null; } };
  const partyAuto = () => { try { return localStorage.getItem(autoKey()) !== '0'; } catch { return true; } };
  const setPartyAuto = on => { try { localStorage.setItem(autoKey(), on ? '1' : '0'); } catch { /* private */ } };
  let partyState = null; // {code, publish: {rev, at} | null}
  function renderPartyButton() {
    if (!ui.party) return;
    const st = partyState, mine = revisionOf(quest);
    const fresh = st?.publish?.rev === mine;
    ui.party.textContent = !st ? t('ed.party') : fresh ? t('ed.party.btn-ok', st.code) : t('ed.party.btn-old', st.code);
    ui.party.classList.toggle('is-stale', Boolean(st) && !fresh);
  }
  async function syncParty({push = false} = {}) {
    const code = partyCode();
    if (!code) { partyState = null; renderPartyButton(); return; }
    const cloud = await ensureCloud().catch(() => null);
    if (!cloud) return;
    const p = await cloud.party.read(code).catch(() => null);
    if (!p) { partyState = null; renderPartyButton(); return; }
    let publish = p.publish;
    if (push && partyAuto() && publish?.rev !== revisionOf(quest) && p.meta.owner === cloud.uid()) publish = await cloud.party.republish(code, quest);
    partyState = {code, publish};
    renderPartyButton();
  }
  const fmtWhen = at => (at ? new Date(at).toLocaleString('ru-RU', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : '—');

  // Stage 5a-2: a live game on real phones — a party with a code, a link and a QR (Realtime Database)
  async function partyDialog() {
    const dlg = h('dialog', {class: 'ed-dialog-party'});
    const body = h('div', {});
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.append(h('h2', {}, t('ed.party.title')), body, h('button', {type: 'button', class: 'button', onclick: close}, t('ed.party.close')));
    document.body.append(dlg);
    dlg.showModal();
    const say = (...nodes) => { body.textContent = ''; body.append(...nodes); };
    say(h('p', {}, t('ed.party.wait')));
    const cloud = await ensureCloud().catch(() => null);
    if (!cloud) { say(h('p', {}, t('ed.party.sign-in'))); return; }
    const keyOf = partyKey();
    let code = partyCode();
    const show = async () => {
      const p = code ? await cloud.party.read(code).catch(() => null) : null;
      if (!p) { code = null; return choose(); }
      const link = `${location.origin}/#play/${code}`;
      const qr = h('div', {class: 'ed-party-qr'});
      say(h('p', {}, t('ed.party.code')), h('p', {class: 'ed-party-code'}, code),
        h('p', {}, h('a', {href: link, target: '_blank', rel: 'noopener'}, link)), qr,
        h('p', {}, t(p.meta.open ? 'ed.party.open' : 'ed.party.closed')),
        versionBox(p),
        h('div', {class: 'ed-row'},
          h('button', {type: 'button', class: 'button', onclick: async () => { await navigator.clipboard?.writeText(link).catch(() => {}); }}, t('ed.party.copy')),
          h('button', {type: 'button', class: 'button', onclick: async () => { await cloud.party.setOpen(code, !p.meta.open); show(); }}, t(p.meta.open ? 'ed.party.lock' : 'ed.party.unlock')),
          h('button', {type: 'button', class: 'button', onclick: () => { code = null; choose(); }}, t('ed.party.new'))),
        h('small', {}, t('ed.party.note')));
      qrInto(qr, link);
    };
    // the version in the game vs the one in the editor; one clear button; the automatic sending switch
    const versionBox = p => {
      const mine = revisionOf(quest), theirs = p.publish?.rev || null, fresh = theirs === mine;
      partyState = {code, publish: p.publish}; renderPartyButton();
      const auto = h('input', {type: 'checkbox', checked: partyAuto(), onchange: e => { setPartyAuto(e.target.checked); if (e.target.checked) syncParty({push: true}).then(show); }});
      return h('div', {class: `ed-party-version${fresh ? ' is-ok' : ' is-stale'}`, role: 'status'},
        h('p', {}, h('b', {}, fresh ? t('ed.party.ver-ok') : t('ed.party.ver-old'))),
        h('p', {}, t('ed.party.ver-game', theirs || t('ed.party.ver-unknown'), fmtWhen(p.publish?.at))),
        h('p', {}, t('ed.party.ver-editor', mine)),
        fresh ? null : h('button', {type: 'button', class: 'button primary', onclick: async () => {
          await cloud.party.republish(code, quest); await show();
        }}, t('ed.party.push', mine)),
        h('label', {class: 'ed-check'}, auto, ' ', t('ed.party.auto')),
        h('small', {}, t('ed.party.ver-note')));
    };
    const choose = () => {
      const teams = h('select', {}, [1, 2, 3, 4].map(n => h('option', {value: String(n), selected: n === 2}, t('ed.party.teams', n))));
      // D-083: the organizer's formal agreement of the test stage — the button waits for the boxes
      const boxes = accepted('organizer') ? [] : AGREEMENT_BOXES.organizer.map(k => h('input', {type: 'checkbox', onchange: () => { go.disabled = boxes.some(b => !b.checked); }}));
      const go = h('button', {type: 'button', class: 'button primary', disabled: boxes.length > 0, onclick: async () => {
          if (boxes.length) accept('organizer');
          say(h('p', {}, t('ed.party.wait')));
          try {
            code = await cloud.party.create(quest, Number(teams.value));
            try { localStorage.setItem(keyOf, code); } catch { /* private */ }
            show();
          } catch (error) {
            record('party.create', errorData(error));
            say(h('p', {}, t('ed.party.denied')), h('pre', {class: 'ed-party-uid'}, `access/organizers/${cloud.uid()} = true`), h('small', {}, t('ed.party.denied-how')));
          }
        }}, t('ed.party.start'));
      say(h('p', {}, t('ed.party.what')), h('label', {}, t('ed.party.teams-label'), ' ', teams),
        ...boxes.map((b, i) => h('label', {class: 'ed-check'}, b, ' ', t(`agree.organizer.${AGREEMENT_BOXES.organizer[i]}`))), go);
    };
    show().catch(error => { record('party.read', errorData(error)); choose(); });
  }
  // QR from qrcode-generator 1.4.4 (MIT; as in Trip Group), loaded only when needed
  function qrInto(box, text) {
    const draw = () => { const qr = globalThis.qrcode(0, 'M'); qr.addData(text); qr.make(); box.innerHTML = qr.createSvgTag({cellSize: 5, margin: 2}); };
    if (globalThis.qrcode) { draw(); return; }
    const s = Object.assign(document.createElement('script'), {src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', onload: draw});
    document.head.append(s);
  }
  function addActivity() {
    const r = E.addActivity(quest, t('ed.act.default', E.activitiesOf(quest).length + 1));
    selected = `act:${r.id}`; lastAct = r.id;
    apply(r.quest, {props: true});
  }

  const task = id => quest.nodes.find(n => n.id === id && n.type === 'task');
  const hasPoint = tk => Number.isFinite(tk?.place?.lat) && Number.isFinite(tk?.place?.lon);

  // --- studio: tabs, logic, play ------------------------------------------------------------------------------------
  async function setTab(next) {
    tab = next;
    for (const b of ui.tabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    ui.mapBox.hidden = tab !== 'map'; ui.hint.hidden = tab !== 'map';
    ui.logicBox.hidden = tab !== 'logic'; ui.codeBox.hidden = tab !== 'code';
    if (tab === 'map') setTimeout(() => map?.invalidateSize(), 0);
    if (tab === 'logic') {
      try { await ensureLogic(); logic?.resize(); if (task(selected)) logic?.showStep(selected); }
      catch (error) { record('studio.blockly', errorData(error)); ui.logicBox.textContent = t('se.load-error', error?.code || 'unknown'); }
    }
    if (tab === 'code') renderCode();
  }
  // П3 (owner 2026-12-06): the quest may be written in code — the same API as the blocks; one source at a time
  const codeMode = () => quest.script?.mode === 'code';
  let codeEditor = null; // CodeMirror (stage A, 2026-12-11); the plain text box when it cannot load
  const themeButton = ed => {
    const b = h('button', {type: 'button', class: 'button ed-code-theme', onclick: () => { ed.toggleTheme(); b.textContent = t(`se.theme.${ed.theme()}`); }}, t(`se.theme.${ed.theme()}`));
    return b;
  };
  function renderCode() {
    codeEditor?.destroy(); codeEditor = null;
    ui.codeBox.textContent = '';
    const api = h('details', {class: 'ed-api'}, h('summary', {}, t('se.api')),
      h('p', {}, h('b', {}, t('se.api.events')), ' ', Object.keys(SCRIPT_EVENTS).join(', ')),
      h('p', {}, h('b', {}, t('se.api.actions')), ' ', SCRIPT_ACTIONS.join(', ')),
      h('small', {}, t('se.api.more')));
    if (!codeMode()) {
      ui.codeBox.append(h('p', {class: 'ed-note'}, t('se.code-note')),
        h('button', {type: 'button', class: 'button', onclick: () => {
          if (!confirm(t('se.to-code-confirm'))) return;
          const code = currentCode();
          logic?.dispose(); logic = null; ui.logicTools = null;
          apply({...quest, script: {mode: 'code', code}});
          renderCode();
        }}, t('se.to-code')), api);
      const shown = currentCode();
      const host = h('div', {class: 'ed-code-cm'});
      const pre = h('pre', {class: 'se-code'}, shown || t('se.code-empty'));
      ui.codeBox.append(shown ? host : pre);
      if (shown) mountCodeEditor(host, {code: shown, readOnly: true}).then(ed => { codeEditor = ed; host.before(themeButton(ed)); })
        .catch(error => { record('studio.codemirror', errorData(error)); host.replaceWith(pre); });
      return;
    }
    const status = h('p', {class: 'ed-code-status'});
    const check = code => {
      const r = inspectScript(code);
      const f = r.ok ? logicFindings(quest, code).filter(x => x.level === 'error') : [];
      status.textContent = !r.ok ? `⚠️ ${t('se.code-error', r.error.line ?? '?', r.error.message)}` : f.length ? `⚠️ ${t(f[0].code, f[0].params)}` : t('se.code-ok', r.handlers.length);
      status.classList.toggle('is-bad', !r.ok || f.length > 0);
    };
    let timer = null;
    const changed = code => { check(code); clearTimeout(timer); timer = setTimeout(() => apply({...quest, script: {mode: 'code', code}}), 500); };
    const area = h('textarea', {class: 'se-code ed-code-edit', spellcheck: false, value: quest.script?.code || '', 'aria-label': t('ed.tab.code'),
      oninput: e => changed(e.target.value),
      onkeydown: e => { if (e.key === 'Tab') { e.preventDefault(); const a = e.target, s = a.selectionStart; a.setRangeText('  ', s, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input')); } }});
    // the editor with hints over the plain box: the same text, the same saving; the box stays if it cannot load
    const host = h('div', {class: 'ed-code-cm'});
    const initial = area.value;
    mountCodeEditor(host, {code: initial, quest: () => quest, onChange: changed,
      check: code => { const r = inspectScript(code); return {syntax: r.ok ? null : r.error, findings: r.ok ? logicFindings(quest, code).map(f => ({...f, text: t(f.code, f.params)})) : []}; }})
      .then(ed => {
        if (!area.isConnected || area.value !== initial) { ed.destroy(); return; }
        codeEditor = ed; area.replaceWith(host);
        host.before(themeButton(ed));
      })
      .catch(error => record('studio.codemirror', errorData(error)));
    ui.codeBox.append(h('p', {class: 'ed-note'}, t('se.code-mode')), h('p', {class: 'ed-note'}, t('se.code-hints')), status, area, api,
      h('button', {type: 'button', class: 'button', onclick: () => {
        if (!confirm(t('se.to-blocks-confirm'))) return;
        apply({...quest, script: {code: ''}});
        renderCode();
      }}, t('se.to-blocks')));
    check(area.value);
  }
  async function ensureLogic() {
    if (logic) return logic;
    if (codeMode()) { // the code is the source: the blocks would overwrite it
      ui.logicBox.textContent = '';
      ui.logicBox.append(h('div', {class: 'ed-note ed-code-only'}, h('p', {}, t('se.logic-is-code')),
        h('button', {type: 'button', class: 'button', onclick: () => setTab('code')}, t('se.open-code'))));
      return null;
    }
    const lib = await loadBlockly();
    if (logic || !ui.logicBox.isConnected) return logic;
    ui.logicBox.textContent = '';
    logic = mountLogic(ui.logicBox, {...lib, media: `${BLOCKLY}media/`, getQuest: () => quest,
      library: cloud?.listRecipes ? {list: () => cloud.listRecipes(), save: r => cloud.saveRecipe(r)} : null,
      onChange: script => apply({...quest, script}),
      onSelectStep: id => { if (task(id)) select(id, {fromBlocks: true}); }});
    if (quest.script?.code && !quest.script?.blocks) ui.issues.prepend(h('p', {class: 'ed-note'}, t('se.code-only')));
    // owner 2026-12-06: the blocks full screen, and the blocks as text for the scenarist (instead of a screenshot)
    const full = h('button', {type: 'button', class: 'button', title: t('ed.logic.full-hint'), onclick: () => setLogicFull(!ui.logicBox.classList.contains('is-full'))}, t('ed.logic.full'));
    ui.logicTools = h('div', {class: 'ed-logic-tools'}, full,
      h('button', {type: 'button', class: 'button', title: t('ed.logic.copy-hint'), onclick: () => copyForScenarist()}, t('ed.logic.copy')));
    ui.logicFullBtn = full;
    ui.logicBox.append(ui.logicTools);
    return logic;
  }
  function setLogicFull(on) {
    ui.logicBox.classList.toggle('is-full', on);
    document.body.classList.toggle('ed-logic-full', on);
    if (ui.logicFullBtn) ui.logicFullBtn.textContent = on ? t('ed.logic.unfull') : t('ed.logic.full');
    setTimeout(() => logic?.resize(), 0);
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.logicBox?.classList.contains('is-full')) setLogicFull(false); });
  // the whole quest as text, from any tab (owner 2026-12-06): the world with forms and coordinates, blocks, code, Ink, checks
  async function copyForScenarist() {
    const code = currentCode();
    const r = buildReport(quest, code, {extra: logic?.findings() || [], robot: false});
    const text = snapshotText({quest, stacks: logic ? logic.stacks() : null, code, build: displayVersion, world: true,
      findings: r.findings.filter(f => f.level === 'error' || f.level === 'warning').map(f => ({level: f.level, text: t(f.code, f.params)}))});
    try { await navigator.clipboard.writeText(text); showSave('copied-logic'); }
    catch { ui.issues.textContent = ''; ui.issues.append(h('p', {class: 'ed-note'}, t('ed.logic.copy-manual')), h('textarea', {rows: 10, readonly: true, class: 'se-code'}, text)); }
  }
  const currentCode = () => (logic ? logic.code() : quest.script?.code || '');

  // «▶ Играть» = build + robot + logic check (owner «да» 2026-11-29): clean → save and the lab; else the report.
  async function play() {
    if (quest.script?.blocks && !logic) { try { await ensureLogic(); } catch {} } // the blocks' own checks need the workspace
    const mode = quest.settings?.check || 'button';
    const r = await fullReport({robot: mode !== 'off', logic: mode !== 'off'});
    if (!r) return; // replaced by a newer check
    report = r;
    renderIssues();
    sendBuild(report);
    if (report.findings.length) { ui.issues.scrollIntoView?.({block: 'nearest'}); return; }
    showSave('clean');
    await goPlay();
  }
  async function goPlay() {
    dirty = true;
    await saveNow();
    location.hash = `#lab/${quest.id}`;
  }
  // The tracker (owner «да» 2026-11-29): the report goes to the lab run document now and stays with the lab's own
  // reports (sessionStorage) — the reader turns findings into GitHub Issues within ~10 minutes.
  function sendBuild(r) {
    const build = {at: r.at, version: displayVersion, ok: r.ok,
      findings: r.findings.map(f => ({level: f.level, kind: f.kind, code: f.code, text: t(f.code, f.params)})),
      robot: r.robot ? {states: r.robot.states, reached: r.robot.finishes.reached, never: r.robot.finishes.never, limit: r.robot.limit} : null,
      markdown: reportMarkdown(r, {quest, code: currentCode(), version: displayVersion, t})};
    try { sessionStorage.setItem(`qg.build.${quest.id}`, JSON.stringify(build)); } catch {}
    // the last 10 builds go together: one report document per quest must not lose a build before the tracker reads it
    let builds = [];
    try { builds = withBuild(JSON.parse(localStorage.getItem(`qg.builds.${quest.id}`) || '[]'), build); localStorage.setItem(`qg.builds.${quest.id}`, JSON.stringify(builds)); } catch { builds = [build]; }
    cloud?.saveLabRun?.(quest.id, quest.title, {v: 2, at: r.at, questId: quest.id, title: quest.title || '', build, builds})
      .catch(error => record('studio.report', errorData(error)));
  }
  async function copyReport() {
    const text = reportMarkdown(report, {quest, code: currentCode(), version: displayVersion, t});
    try { await navigator.clipboard.writeText(text); showSave('copied'); }
    catch { ui.issues.append(h('pre', {class: 'se-code'}, text)); }
  }

  // Items (K2; classes and instances, owner 2026-12-06): a class is a kind of thing — title, icon, description,
  // properties, buttons; an instance is one thing of a class with its own place and, if wanted, its own look and values.
  // As in games: an item definition and the item instances in the world.
  const ICONS = ['📦', '🗝️', '💎', '🪙', '📜', '🧭', '🔦', '🧰', '🍎', '💊', '🔋', '🪼', '🧾', '🏺', '🗺️', '⚔️', '🛡️', '🎁', '🔮', '📷'];
  const itemClasses = (q = quest) => (q.items || []).filter(i => !i.of);
  const instancesOf = (cls, q = quest) => (q.items || []).filter(i => i.of === cls);
  const freeId = (q, stem) => { let n = 1; while ([...(q.items || []), ...(q.characters || []), ...(q.zones || [])].some(i => i.id === `${stem}${n}`)) n++; return `${stem}${n}`; };
  function itemTitleOf(q, id) {
    const it = (q.items || []).find(i => i.id === id);
    const cls = it?.of ? (q.items || []).find(i => i.id === it.of) : it;
    return it?.title || cls?.title || id;
  }
  function itemWhereText(it) {
    const w = it.start || {where: 'nowhere'};
    if (w.where === 'step') { const n = quest.nodes.find(x => x.id === w.step) || (quest.zones || []).find(x => x.id === w.step); return t('ed.item.where.step-of', n?.title || w.step); }
    return t(`ed.item.where.${w.where}`);
  }
  function newClass(q) {
    const id = freeId(q, 'class');
    return {id, quest: {...q, items: [...(q.items || []), {id, title: t('ed.item.new', itemClasses(q).length + 1), icon: '📦', props: {}}]}};
  }
  function newInstance(q, cls, start = {where: 'nowhere'}) {
    const id = freeId(q, 'item');
    return {id, quest: {...q, items: [...(q.items || []), {id, of: cls, ...(start ? {start} : {})}]}};
  }
  function addClass() {
    const r = newClass(quest);
    selected = `item:${r.id}`;
    apply(r.quest, {props: true});
  }
  function addInstance(cls) {
    const r = newInstance(quest, cls);
    selected = `item:${r.id}`;
    apply(r.quest, {props: true});
  }
  const parseValue = raw => { const v = String(raw).trim(); if (v === '') return ''; if (/^(да|true)$/i.test(v)) return true; if (/^(нет|false)$/i.test(v)) return false; return Number.isFinite(Number(v)) ? Number(v) : v; };
  const showValue = v => (v === true ? t('play.yes') : v === false ? t('play.no') : String(v));
  function iconField(value, onPick, own = true) {
    return h('div', {class: 'ed-field'}, h('span', {}, t('ed.item.icon')),
      iconPicker(ICONS, value, onPick, own ? '📦' : undefined),
      h('small', {}, own ? t('ed.item.icon-hint') : t('ed.inst.icon-hint')));
  }
  // The icon picker (owner 2026-12-06): quick choices, any emoji typed in, and the whole free library (Fluent Emoji,
  // ~1600 pictures) with groups and a search — the phone shows the same picture
  const iconCat = {open: false, query: '', group: 'Предметы', list: null, groups: []};
  function iconPicker(quick, value, onPick, empty) {
    const grid = h('div', {class: 'ed-icons ed-catalog'});
    const fill = () => {
      grid.textContent = '';
      if (!iconCat.list) { grid.append(h('small', {}, t('ed.icon.loading'))); return; }
      const q = iconCat.query.trim().toLowerCase();
      const found = iconCat.list.filter(([g, grp, name, kw]) => (q ? `${name} ${kw} ${g}`.toLowerCase().includes(q) : grp === iconCat.group)).slice(0, 240);
      grid.append(...found.map(([g, , name]) => h('button', {type: 'button', class: g === value ? 'is-on' : '', title: name, 'aria-label': name, onclick: () => onPick(g)}, pic(g))),
        found.length ? null : h('small', {}, t('ed.icon.none')));
    };
    const load = () => import('./editor/emoji-catalog.js').then(m => { iconCat.list = m.default; iconCat.groups = m.GROUPS; renderProps(); });
    if (iconCat.open && !iconCat.list) load();
    const box = iconCat.open ? h('div', {class: 'ed-catalog-box'},
      h('input', {type: 'search', value: iconCat.query, placeholder: t('ed.icon.search'), 'aria-label': t('ed.icon.search'), oninput: e => { iconCat.query = e.target.value; fill(); }}),
      h('div', {class: 'ed-catalog-groups'}, (iconCat.groups.length ? iconCat.groups : [iconCat.group]).map(g => h('button', {type: 'button', class: `button${g === iconCat.group && !iconCat.query ? ' primary' : ''}`,
        onclick: () => { iconCat.group = g; iconCat.query = ''; renderProps(); }}, g))),
      grid) : null;
    if (box) fill();
    return h('div', {},
      h('div', {class: 'ed-icons'}, quick.map(ic => h('button', {type: 'button', class: ic === value ? 'is-on' : '', 'aria-label': ic, onclick: () => onPick(ic)}, pic(ic))),
        h('input', {value: value || '', maxlength: '8', 'aria-label': t('ed.item.icon-own'), placeholder: t('ed.item.icon-own'), onchange: e => onPick(e.target.value.trim() || empty)})),
      h('button', {type: 'button', class: 'button ed-catalog-toggle', onclick: () => { iconCat.open = !iconCat.open; renderProps(); }}, t(iconCat.open ? 'ed.icon.close' : 'ed.icon.all')),
      box);
  }
  // Ink dialogue of a character (owner 2026-12-06): plain text, checked as you type, «▶ Проиграть» right here
  const talkPreview = {char: null, saved: null, view: null, log: [], mem: {}};
  // the scenario's own functions a dialogue can call (blocks «Функции» / «Библиотека»): name(parameters)
  function ownFunctionsNote() {
    const all = scriptFunctions(quest.script?.code);
    const mangled = f => /_[0-9A-F]{2}_[0-9A-F]{2}/.test(f.name); // a Cyrillic name: Blockly writes it as _D1_86…
    const ok = dialogFunctions(all).filter(f => !mangled(f));
    const bad = all.filter(mangled).length;
    return h('small', {class: 'ed-dialog-own'}, ok.length ? t('ed.dialog.own', ok.map(f => `${f.pure ? '📖 ' : ''}${f.name}(${f.params.join(', ')})`).join(', ')) : t('ed.dialog.own-none'),
      bad ? ` ${t('ed.dialog.own-latin', bad)}` : '');
  }
  function dialogField(c) {
    const status = h('small', {class: 'ed-dialog-status'});
    const play = h('div', {class: 'ed-dialog-play'});
    const check = src => {
      const r = src.trim() ? compileDialog(src, scriptFunctions(quest.script?.code)) : {errors: [], warnings: []};
      status.textContent = !src.trim() ? t('ed.dialog.empty') : r.errors.length ? `⚠️ ${r.errors[0]}` : t('ed.dialog.ok', r.warnings.length);
      status.classList.toggle('is-bad', r.errors.length > 0);
      return r;
    };
    const vars = Object.fromEntries((quest.vars || []).map(v => [v.id, v.initial ?? null]));
    const stub = (name, args) => (name === 'random' ? 0.5 : name === 'now' ? Date.now() : say(name, args, true));
    const say = (name, args, quiet = false) => { if (!quiet) talkPreview.log.push(`⚙ ${name}(${args.map(a => JSON.stringify(a)).join(', ')})`);
      return name === 'playerName' ? t('ed.dialog.player') : name === 'playerTeam' ? 'A' : name === 'has' ? false : name === 'countOf' ? 0 : name === 'get' ? (vars[args[0]] ?? null) : name === 'takeOf' ? true : null; };
    const paintPlay = () => {
      play.textContent = '';
      const v = talkPreview.char === c.id ? talkPreview.view : null;
      if (!v) return;
      play.append(...talkPreview.log.map(l => h('p', {class: l.startsWith('⚙') ? 'ed-dialog-fx' : ''}, l)),
        ...v.choices.map((x, i) => h('button', {type: 'button', class: 'button', onclick: () => step(d => d.choose(i), `» ${x}`)}, x)),
        ...(v.choices.length ? [] : [h('small', {}, t('ed.dialog.end'))]));
    };
    // the scenario's own functions run for real, but on a draft: the game API is a stub, the memory — the preview's own
    // (the handlers «при старте» fill it first, so the tables are there); the real game never changes from here
    const draftApi = Object.fromEntries(SCRIPT_ACTIONS.map(n => [n, (...a) => stub(n, a)]));
    const memory = {load: () => talkPreview.mem, save: m => { talkPreview.mem = m; }};
    const step = (fn, said = null) => {
      let own = null;
      try {
        if (said) talkPreview.log.push(said);
        const src = (quest.characters || []).find(x => x.id === c.id)?.dialog || ''; // the text as typed now
        const code = quest.script?.code || '';
        if (!talkPreview.saved) { talkPreview.mem = {}; runScript(code, draftApi, [{type: 'start', step: null}], {memory}); }
        const d = openDialog(src, {saved: talkPreview.saved, seed: 1, functions: scriptFunctions(code),
          call: (name, args) => {
            if (DIALOG_API.includes(name)) return say(name, args);
            own ??= scriptSession(code, draftApi, {memory});
            const v = own.call(name, args);
            talkPreview.log.push(`⚙ ${name}(${args.map(a => JSON.stringify(a)).join(', ')}) → ${JSON.stringify(v)}`);
            return v;
          }});
        const r = fn(d);
        own?.close();
        talkPreview.saved = r.state; talkPreview.view = r; talkPreview.log.push(...r.lines);
      } catch (e) { talkPreview.log.push(`⚠️ ${String(e?.message || e).slice(0, 200)}`); talkPreview.view = {choices: []}; }
      paintPlay();
    };
    const box = h('div', {class: 'ed-field ed-dialog'}, h('span', {}, t('ed.dialog')),
      h('textarea', {class: 'ed-code', rows: 10, spellcheck: false, maxlength: '20000', value: c.dialog || '', placeholder: t('ed.dialog.placeholder'),
        oninput: e => { check(e.target.value); updateChar(c.id, {dialog: e.target.value || undefined}, false); }}),
      status,
      h('div', {class: 'ed-row'},
        h('button', {type: 'button', class: 'button', onclick: () => { Object.assign(talkPreview, {char: c.id, saved: null, view: null, log: []}); step(d => d.start()); }}, t('ed.dialog.play')),
        h('button', {type: 'button', class: 'button', onclick: () => { if (talkPreview.char !== c.id || !talkPreview.saved) return; talkPreview.log.push('— ' + t('ed.dialog.again')); step(d => d.start()); }}, t('ed.dialog.again'))),
      play,
      h('small', {}, t('ed.dialog.hint')), ownFunctionsNote());
    check(c.dialog || '');
    paintPlay();
    return box;
  }
  function itemPanel(id) {
    const it = (quest.items || []).find(i => i.id === id);
    if (!it) return [h('p', {class: 'ed-empty'}, t('ed.select'))];
    return it.of ? instancePanel(it) : classPanel(it);
  }
  // properties — of a class, a zone, a character, an activity (П2, owner 2026-12-06): any name, number / text / да-нет
  function propsEditor(current, save, hint) {
    const props = Object.entries(current || {});
    const setProps = entries => save(Object.fromEntries(entries.filter(([k]) => k)));
    return h('div', {class: 'ed-field ed-props-editor'}, h('span', {}, t('ed.item.props')), h('small', {}, hint),
      h('ol', {class: 'ed-vars'}, props.map(([k, v], i) => h('li', {class: 'ed-prop'},
        h('input', {value: k, 'aria-label': t('ed.item.prop-name'), placeholder: 'weight', onchange: e => setProps(props.map((p, j) => (j === i ? [e.target.value.trim(), p[1]] : p)))}),
        h('input', {value: showValue(v), 'aria-label': t('ed.item.prop-value'), onchange: e => setProps(props.map((p, j) => (j === i ? [p[0], parseValue(e.target.value)] : p)))}),
        h('button', {type: 'button', class: 'button', 'aria-label': t('ed.item.prop-delete'), onclick: () => setProps(props.filter((_, j) => j !== i))}, '×')))),
      h('button', {type: 'button', class: 'ed-add', onclick: () => { let n = props.length + 1; while ((current || {})[`prop${n}`] !== undefined) n++; setProps([...props, [`prop${n}`, 0]]); }}, t('ed.item.prop-add')));
  }
  function classPanel(it) {
    const list = quest.items || [];
    const id = it.id;
    const up = (patch, props = false) => apply({...quest, items: (quest.items || []).map(i => (i.id === id ? {...i, ...patch} : i))}, {props}); // the current quest: typing does not redraw this panel
    const mine = instancesOf(id);
    return [
      h('h2', {}, `${it.icon || '📦'} ${it.title || it.id}`),
      h('p', {class: 'ed-note'}, t('ed.class.what')),
      field(t('ed.item.title'), h('input', {value: it.title || '', maxlength: String(LIMITS.title), oninput: e => up({title: e.target.value})})),
      field(t('ed.item.text'), h('textarea', {rows: 3, maxlength: String(LIMITS.text), value: it.text || '', oninput: e => up({text: e.target.value || undefined})}), t('ed.item.text-hint')),
      iconField(it.icon, ic => up({icon: ic}, true)),
      propsEditor(it.props, next => up({props: next}, true), t('ed.item.props-hint')),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: it.take !== false, onchange: e => up({take: e.target.checked ? undefined : false})}),
        ' ', t('ed.item.take')),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(it.hidden), onchange: e => up({hidden: e.target.checked || undefined}, true)}),
        ' ', t('ed.item.hidden')),
      wearEditor(it, up),
      commandsEditor(it.commands, (next, re) => up({commands: next}, re)),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.class.instances', mine.length)),
        h('small', {}, mine.length ? mine.map(i => `${i.title || it.title} — ${itemWhereText(i)}`).join('; ') : t('ed.class.none')),
        h('button', {type: 'button', class: 'ed-add', onclick: () => addInstance(id)}, t('ed.inst.add'))),
      field(t('ed.item.id'), h('input', {value: it.id, readonly: true}), t('ed.class.id-hint')),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => {
        selected = null; apply({...quest, items: list.filter(i => i.id !== id && i.of !== id)}, {props: true});
      }}, mine.length ? t('ed.class.delete-all', mine.length) : t('ed.class.delete'))),
    ];
  }
  // D-079: where the thing is worn (the paper doll — «в руку» for now) and the sensor it carries, for any universe:
  // a detector of anomalies, a dowsing rod, a metal detector — the scenarist names the zones' tag, the range, the word
  function sensorTags() { return [...new Set([...(quest.zones || []).map(z => z.sense), ...(quest.items || []).map(i => i.sensor?.tag)].filter(Boolean))]; }
  function wearEditor(it, up) {
    const s = it.sensor;
    const setS = patch => { const next = {...(s || {tag: t('ed.sensor.tag-default'), range: 150}), ...patch};
      for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === '') delete next[k]; up({sensor: next}, true); };
    const tags = `ed-sense-tags-${it.id}`;
    return h('div', {class: 'ed-field'}, h('span', {}, t('ed.wear')), h('small', {}, t('ed.wear-hint')),
      h('select', {onchange: e => up({wear: e.target.value || undefined, ...(e.target.value ? {} : {sensor: undefined})}, true)},
        h('option', {value: '', selected: !it.wear}, t('ed.wear.none')), h('option', {value: 'hand', selected: it.wear === 'hand'}, t('ed.wear.hand'))),
      it.wear === 'hand' ? h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(s), onchange: e => (e.target.checked ? setS({}) : up({sensor: undefined}, true))}), ' ', t('ed.sensor.on')) : null,
      it.wear === 'hand' && s ? h('div', {class: 'ed-sensor'},
        h('small', {}, t('ed.sensor.hint')),
        h('datalist', {id: tags}, sensorTags().map(x => h('option', {value: x}))),
        h('label', {}, t('ed.sensor.tag'), ' ', h('input', {value: s.tag, list: tags, maxlength: '30', onchange: e => setS({tag: e.target.value.trim() || t('ed.sensor.tag-default')})})),
        h('label', {}, t('ed.sensor.range'), ' ', h('input', {type: 'number', min: '5', max: '2000', step: '5', value: String(s.range), onchange: e => setS({range: Math.max(5, Math.min(2000, Number(e.target.value) || 150))})}), ' м'),
        h('label', {}, t('ed.sensor.label'), ' ', h('input', {value: s.label || '', maxlength: '24', placeholder: t('ed.sensor.label-ph'), onchange: e => setS({label: e.target.value.trim() || undefined})})),
        h('label', {}, t('ed.sensor.sound'), ' ', h('select', {onchange: e => setS({sound: e.target.value === 'click' ? undefined : e.target.value})},
          ['click', 'beep', 'none'].map(v => h('option', {value: v, selected: (s.sound || 'click') === v}, t(`ed.sensor.sound.${v}`)))))) : null);
  }
  function instancePanel(it) {
    const list = quest.items || [];
    const id = it.id;
    const cls = list.find(i => i.id === it.of) || {};
    const up = (patch, props = false) => apply({...quest, items: (quest.items || []).map(i => (i.id === id ? Object.fromEntries(Object.entries({...i, ...patch}).filter(([, v]) => v !== undefined)) : i))}, {props});
    const base = cls.props || {};
    const own = it.props || {};
    const setOwn = (k, v) => { const next = {...own}; if (v === undefined) delete next[k]; else next[k] = v; up({props: Object.keys(next).length ? next : undefined}, true); };
    const w = it.start || {where: 'nowhere'};
    // a thing lies in a zone or at a task's place (Free Play: zones first)
    const steps = [...(quest.zones || []).map(z => ({id: z.id, title: `◎ ${z.title || z.id}`})), ...quest.nodes.filter(n => n.type === 'task')];
    return [
      h('h2', {}, `${it.icon || cls.icon || '📦'} ${it.title || cls.title || it.id}`),
      h('p', {class: 'ed-note'}, t('ed.inst.what', cls.title || it.of)),
      field(t('ed.inst.class'), h('select', {onchange: e => up({of: e.target.value}, true)},
        itemClasses().map(c => h('option', {value: c.id, selected: c.id === it.of}, `${c.icon || '📦'} ${c.title || c.id}`)))),
      field(t('ed.inst.title'), h('input', {value: it.title || '', placeholder: cls.title || '', maxlength: String(LIMITS.title), oninput: e => up({title: e.target.value || undefined})}), t('ed.inst.own-hint')),
      field(t('ed.inst.text'), h('textarea', {rows: 2, maxlength: String(LIMITS.text), placeholder: cls.text || '', value: it.text || '', oninput: e => up({text: e.target.value || undefined})})),
      iconField(it.icon, ic => up({icon: ic}, true), false),
      it.icon ? h('button', {type: 'button', class: 'button', onclick: () => up({icon: undefined}, true)}, t('ed.inst.icon-reset', cls.icon || '📦')) : null,
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.item.start')),
        choice(t('ed.item.start'), ['nowhere', 'player', 'step'].map(k => [k, t(`ed.item.where.${k}`)]), w.where,
          v => up({start: v === 'step' ? {where: 'step', step: w.step || steps[0]?.id} : {where: v}}, true)),
        w.where === 'step' ? h('select', {'aria-label': t('ed.item.where.step'), onchange: e => up({start: {where: 'step', step: e.target.value}}, true)},
          steps.map(n => h('option', {value: n.id, selected: n.id === w.step}, n.title || n.id))) : null,
        h('small', {}, t('ed.item.start-hint'))),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.inst.props')), h('small', {}, t('ed.inst.props-hint')),
        Object.keys(base).length ? h('ol', {class: 'ed-vars'}, Object.entries(base).map(([k, v]) => h('li', {class: 'ed-prop'},
          h('input', {value: k, readonly: true, 'aria-label': t('ed.item.prop-name')}),
          h('input', {value: k in own ? showValue(own[k]) : '', placeholder: showValue(v), 'aria-label': t('ed.item.prop-value'),
            onchange: e => setOwn(k, e.target.value.trim() === '' ? undefined : parseValue(e.target.value))})))) : h('small', {}, t('ed.inst.no-props'))),
      field(t('ed.inst.hidden'), h('select', {onchange: e => up({hidden: e.target.value === '' ? undefined : e.target.value === 'yes'}, true)},
        [['', t('ed.inst.hidden.class', t(cls.hidden ? 'ed.inst.hidden.yes' : 'ed.inst.hidden.no'))], ['yes', t('ed.inst.hidden.yes')], ['no', t('ed.inst.hidden.no')]]
          .map(([v, label]) => h('option', {value: v, selected: v === (it.hidden === undefined ? '' : it.hidden ? 'yes' : 'no')}, label)))),
      h('button', {type: 'button', class: 'button', onclick: () => { select(`item:${it.of}`); }}, t('ed.inst.open-class')),
      field(t('ed.item.id'), h('input', {value: it.id, readonly: true}), t('ed.item.id-hint')),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => {
        selected = null; apply({...quest, items: list.filter(i => i.id !== id)}, {props: true});
      }}, t('ed.item.delete'))),
    ];
  }

  // Zones (K3): named places with no task — a circle or an object's contour; behaviour comes from the blocks
  // («когда игрок вошёл в зону», таймеры). As Wherigo Zone. Drawing tools (Leaflet-Geoman) come in K3.2.
  const zoneText = z => [byContour(z.place) ? t(z.place.shape.type === 'area' ? 'ed.zone.kind.area' : 'ed.zone.kind.line') : t('ed.zone.kind.circle', z.place.radiusM),
    z.visible ? t('ed.zone.visible-short') : null].filter(Boolean).join(' · ');
  function addZone(place) {
    const list = quest.zones || [];
    let n = list.length + 1; while (list.some(z => z.id === `zone${n}`)) n++;
    const c = map ? map.getCenter() : null;
    const at = place || {kind: 'circle', lat: E.round(c?.lat ?? quest.nodes.find(x => x.place?.lat)?.place.lat ?? 50.97), lon: E.round(c?.lng ?? quest.nodes.find(x => x.place?.lon)?.place.lon ?? 11.03)};
    const z = {id: `zone${n}`, title: t('ed.zone.new', n), place: {...ZONE_DEFAULTS, ...at}};
    selected = `zone:${z.id}`;
    apply({...quest, zones: [...list, z]}, {props: true});
  }
  function updateZone(id, patch, props = true) {
    apply({...quest, zones: (quest.zones || []).map(z => (z.id === id ? {...z, ...patch} : z))}, {props});
  }
  function zonePanel(id) {
    const list = quest.zones || [];
    const z = list.find(x => x.id === id);
    if (!z) return [h('p', {class: 'ed-empty'}, t('ed.select'))];
    const p = z.place;
    return [
      h('h2', {}, `◎ ${z.title || z.id}`),
      field(t('ed.zone.title'), h('input', {value: z.title || '', maxlength: String(LIMITS.title), oninput: e => updateZone(id, {title: e.target.value}, false)})),
      placeBlock(`zone:${id}`, p, place => updateZone(id, {place})),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(z.visible), onchange: e => updateZone(id, {visible: e.target.checked || undefined})}),
        ' ', t('ed.zone.visible')),
      // D-055: «звать игрока» — the badge on «Сейчас» and the tappable spot on the map (off for a quiet zone)
      h('label', {class: 'ed-check', title: t('ed.invite.hint')}, h('input', {type: 'checkbox', checked: z.invite !== false, onchange: e => updateZone(id, {invite: e.target.checked ? undefined : false})}),
        ' ', t('ed.invite')),
      propsEditor(z.props, next => updateZone(id, {props: Object.keys(next).length ? next : undefined}), t('ed.obj.props-hint')),
      // D-049: a zone is an object — a card in «Сейчас» with its own buttons while the player is inside
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.item.icon')), iconPicker(ZONE_ICONS, z.icon, ic => updateZone(id, {icon: ic}), '📍')),
      field(t('ed.zone.text'), h('textarea', {rows: 3, maxlength: String(LIMITS.text), value: z.text || '', oninput: e => updateZone(id, {text: e.target.value || undefined}, false)}), t('ed.zone.text-hint')),
      h('label', {class: 'ed-check', title: t('ed.zone.alert-hint')}, h('input', {type: 'checkbox', checked: Boolean(z.alert), onchange: e => updateZone(id, {alert: e.target.checked || undefined})}),
        ' ', t('ed.zone.alert')),
      // D-079: what a sensor in hand feels here — the tag the scenarist names (аномалия, магия, клад…)
      field(t('ed.zone.sense'), h('span', {}, h('datalist', {id: `ed-zone-sense-${id}`}, sensorTags().map(x => h('option', {value: x}))),
        h('input', {value: z.sense || '', list: `ed-zone-sense-${id}`, maxlength: '30', placeholder: t('ed.zone.sense-ph'), onchange: e => updateZone(id, {sense: e.target.value.trim() || undefined})})), t('ed.zone.sense-hint')),
      commandsEditor(z.commands, (next, re) => updateZone(id, {commands: next}, re)),
      zoneStatesEditor(z),
      h('p', {class: 'ed-note'}, t('ed.zone.how')),
      field(t('ed.item.id'), h('input', {value: z.id, readonly: true}), t('ed.zone.id-hint')),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => {
        // tasks placed by this zone (D-042) keep the reference — the build shows it; say so before
        const refs = (quest.nodes || []).filter(n => n.place?.kind === 'zone' && n.place.zone === id).length;
        if (refs && !confirm(t('ed.zone.delete-refs', refs))) return;
        selected = null; apply({...quest, zones: list.filter(x => x.id !== id)}, {props: true});
      }}, t('ed.zone.delete'))),
    ];
  }

  // K4: characters (Wherigo Character) and the buttons (commands) of characters and items. A command «с чем» asks
  // the player for a target: from the backpack, from what is near, or either (owner «да» 2026-11-30).
  const ZONE_ICONS = ['📍', '🚪', '🔒', '📦', '🧰', '⚠️', '☢️', '🔥', '💧', '🏚️', '🗝️', '💻', '📡', '⛺', '🕳️', '🌲'];
  const CHAR_ICONS = ['🧑', '🧙', '🧝', '🧔', '👩', '👵', '👮', '💂', '🧛', '🧟', '👻', '🤖', '🐉', '🦊', '🐱', '🦉'];
  function commandsEditor(list, onChange) {
    const cmds = list || [];
    const set = (next, re = true) => onChange(next.length ? next : undefined, re);
    const nextId = () => { let n = cmds.length + 1; while (cmds.some(c => c.id === `cmd${n}`)) n++; return `cmd${n}`; };
    return h('div', {class: 'ed-field'}, h('span', {}, t('ed.cmd.title')), h('small', {}, t('ed.cmd.hint')),
      h('ol', {class: 'ed-vars ed-cmds'}, cmds.map((c, i) => h('li', {},
        h('input', {value: c.title, maxlength: String(LIMITS.command), 'aria-label': t('ed.cmd.name'), placeholder: t('ed.cmd.name'),
          onchange: e => set(cmds.map((x, j) => (j === i ? {...x, title: e.target.value.trim() || x.title} : x)), false)}),
        h('input', {value: c.id, maxlength: '40', 'aria-label': t('ed.cmd.id'), title: t('ed.cmd.id'),
          onchange: e => { const v = e.target.value.trim(); if (/^[A-Za-z0-9_-]{1,40}$/.test(v) && v !== 'take') set(cmds.map((x, j) => (j === i ? {...x, id: v} : x))); }}),
        h('select', {'aria-label': t('ed.cmd.with'), onchange: e => set(cmds.map((x, j) => (j === i ? {...x, with: e.target.value || undefined} : x)), false)},
          ['', 'item', 'near', 'any'].map(w => h('option', {value: w, selected: (c.with || '') === w}, t(`ed.cmd.with.${w || 'none'}`)))),
        h('label', {class: 'ed-check', title: t('ed.cmd.on-hint')}, h('input', {type: 'checkbox', checked: c.on !== false,
          onchange: e => set(cmds.map((x, j) => (j === i ? {...x, on: e.target.checked ? undefined : false} : x)), false)}), ' ', t('ed.cmd.on')),
        h('button', {type: 'button', class: 'button', 'aria-label': t('ed.cmd.delete'), onclick: () => set(cmds.filter((_, j) => j !== i))}, '×')))),
      cmds.length < LIMITS.commands ? h('button', {type: 'button', class: 'ed-add', onclick: () => set([...cmds, {id: nextId(), title: t('ed.cmd.new')}])}, t('ed.cmd.add')) : null);
  }
  function addChar(point = null, place = null) {
    const list = quest.characters || [];
    const taken = new Set([...list, ...(quest.items || [])].map(x => x.id));
    let n = list.length + 1; while (taken.has(`npc${n}`)) n++;
    const c = map ? map.getCenter() : null;
    // a character keeps the form it was put by: an object's contour or a drawn form (owner 2026-12-06), else a 20 m circle
    const ch = {id: `npc${n}`, title: t('ed.char.new', n), icon: '🧑', place: place ? {...ZONE_DEFAULTS, ...place} : {...ZONE_DEFAULTS, radiusM: 20, kind: 'circle',
      lat: point?.lat ?? E.round(c?.lat ?? 50.97), lon: point?.lon ?? E.round(c?.lng ?? 11.03)}, commands: []}; // «Поговорить» comes from the Ink dialogue (QA 2026-12-06)
    selected = `char:${ch.id}`;
    apply({...quest, characters: [...list, ch]}, {props: true});
  }
  function updateChar(id, patch, props = true) {
    apply({...quest, characters: (quest.characters || []).map(c => (c.id === id ? {...c, ...patch} : c))}, {props});
  }
  // «Место» (owner 2026-12-06): one block for every object of the world — a circle, a drawn form or an object's contour;
  // the GPS margin, the exit margin, coordinates, «Править форму на карте». As a collider in game engines: the object
  // does not care which form it has, «вошёл / рядом» is the same. key — the selection key of the object.
  function placeBlock(key, p, setPlace) {
    const up = patch => setPlace({...p, ...patch});
    const contour = byContour(p);
    const editable = geoman && (!contour || (p.shape.type === 'area' && p.shape.rings.length === 1));
    const coords = h('input', {value: `${p.lat}, ${p.lon}`, placeholder: '50.97, 11.02', 'aria-label': t('ed.f.coords'), onchange: e => {
      const pt = E.parseCoordinates(e.target.value);
      if (!pt) { coordsMsg.textContent = t('ed.f.coords-bad'); return; }
      setPlace({...p, ...(contour ? {...circlePlace(p), radiusM: 20} : {}), lat: pt.lat, lon: pt.lon});
      if (map) map.setView([pt.lat, pt.lon], Math.max(map.getZoom(), 17));
    }});
    const coordsMsg = h('small', {}, t('ed.f.coords-hint'));
    return h('div', {class: 'ed-field ed-place-block'}, h('span', {}, t('ed.place')),
      contour
        ? h('div', {class: 'ed-contour'}, h('p', {}, p.osm ? t(p.shape.type === 'area' ? 'ed.f.zone-area' : 'ed.f.zone-line', p.osm) : t('ed.f.zone-drawn')),
          h('button', {type: 'button', class: 'button', onclick: () => setPlace({...p, ...circlePlace(p), radiusM: 20})}, t('ed.f.zone-to-circle')))
        : field(t('ed.place.radius'), h('input', {type: 'number', min: String(LIMITS.radiusMin), max: String(LIMITS.radiusMax), value: String(p.radiusM),
          onchange: e => up({radiusM: Number(e.target.value)})})),
      field(t('ed.f.player-radius'), h('input', {type: 'number', min: '0', max: String(LIMITS.playerRadiusMax), value: String(p.playerRadiusM ?? 0),
        onchange: e => up({playerRadiusM: Number(e.target.value)})}), t('ed.zone.margin-hint')),
      field(t('ed.f.exit'), h('input', {type: 'number', min: '0', max: String(LIMITS.exitBufferMax), value: String(p.exitBufferPct ?? 15),
        onchange: e => up({exitBufferPct: Number(e.target.value)})}), t('ed.f.exit-hint')),
      h('label', {class: 'ed-field'}, h('span', {}, t('ed.f.coords')), coords, coordsMsg),
      editable ? h('button', {type: 'button', class: `button${editing === key ? ' primary' : ''}`, onclick: () => {
        editing = editing === key ? null : key; renderMap(); renderProps();
      }}, t(editing === key ? 'ed.zone.edit-done' : 'ed.zone.edit')) : h('small', {}, t('ed.zone.edit-complex')),
      h('small', {}, t('ed.place.how')));
  }
  function charPanel(id) {
    const list = quest.characters || [];
    const c = list.find(x => x.id === id);
    if (!c) return [h('p', {class: 'ed-empty'}, t('ed.select'))];
    const p = c.place;
    return [
      h('h2', {}, `${c.icon || '🧑'} ${c.title || c.id}`),
      field(t('ed.char.title'), h('input', {value: c.title || '', maxlength: String(LIMITS.title), oninput: e => updateChar(id, {title: e.target.value}, false)})),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.item.icon')), iconPicker(CHAR_ICONS, c.icon, ic => updateChar(id, {icon: ic}), '🧑')),
      placeBlock(`char:${id}`, p, place => updateChar(id, {place})),
      propsEditor(c.props, next => updateChar(id, {props: Object.keys(next).length ? next : undefined}), t('ed.obj.props-hint')),
      field(t('ed.char.text'), h('textarea', {rows: 3, maxlength: String(LIMITS.text), value: c.text || '', oninput: e => updateChar(id, {text: e.target.value || undefined}, false)}), t('ed.char.text-hint')),
      dialogField(c),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: c.visible !== false, onchange: e => updateChar(id, {visible: e.target.checked ? undefined : false})}),
        ' ', t('ed.char.visible')),
      h('label', {class: 'ed-check', title: t('ed.invite.hint')}, h('input', {type: 'checkbox', checked: c.invite !== false, onchange: e => updateChar(id, {invite: e.target.checked ? undefined : false})}),
        ' ', t('ed.invite')),
      commandsEditor(c.commands, (next, re) => updateChar(id, {commands: next}, re)),
      h('p', {class: 'ed-note'}, t('ed.char.how')),
      field(t('ed.item.id'), h('input', {value: c.id, readonly: true}), t('ed.char.id-hint')),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => {
        selected = null; apply({...quest, characters: list.filter(x => x.id !== id)}, {props: true});
      }}, t('ed.char.delete'))),
    ];
  }

  // Variables of the quest (game memory: number, text, yes/no, list) — in the tree like any object.
  // «Мини-игры» (D-050): the quest's mini-games as data — id (never changes), kind, difficulty, title, rules, colours;
  // the logic calls them by id. «👁 Как увидит игрок» opens the very player overlay here, without the lab.
  const MINI_DEFAULT_COLOURS = Object.freeze({bg: '#ffffff', wire: '#000000', lit: '#00ffff'}); // net.c's own palette
  function minisPanel() {
    const list = quest.minigames || [];
    const setList = (next, props = true) => apply({...quest, minigames: next.length ? next : undefined}, {props});
    const up = (i, patch, props = true) => setList(list.map((x, j) => {
      if (j !== i) return x;
      const m = {...x, ...patch};
      for (const k of Object.keys(m)) if (m[k] === undefined) delete m[k];
      return m;
    }), props);
    const card = (m, i) => {
      const kind = MINIGAMES[m.kind] || MINIGAMES.net;
      const colours = m.colours || {};
      const setColour = (role, v) => { const c = {...colours}; if (v) c[role] = v; else delete c[role]; up(i, {colours: Object.keys(c).length ? c : undefined}); };
      return h('li', {class: 'ed-mini'},
        h('h3', {}, `🧩 ${m.title || m.id}`),
        field(t('ed.mini.title'), h('input', {value: m.title || '', maxlength: String(LIMITS.title), onchange: e => up(i, {title: e.target.value.trim() || m.title})})),
        field(t('ed.mini.kind'), h('select', {onchange: e => up(i, {kind: e.target.value, params: undefined})},
          Object.keys(MINIGAMES).map(k => h('option', {value: k, selected: m.kind === k}, t(`mini.${k}`))))),
        field(t('ed.mini.params'), h('select', {onchange: e => up(i, {params: e.target.value || undefined})},
          [h('option', {value: '', selected: !m.params}, t('ed.mini.params-default', kind.params)),
            ...kind.presets.map(p => h('option', {value: p, selected: m.params === p}, t(`mini.${m.kind}.preset.${p}`)))]), t('ed.mini.params-hint')),
        field(t('ed.mini.rules'), h('textarea', {rows: 3, maxlength: String(LIMITS.text), value: m.rules || '', placeholder: t(`mini.${m.kind}.help`),
          onchange: e => up(i, {rules: e.target.value.trim() || undefined}, false)}), t('ed.mini.rules-hint')),
        // D-062: leaving the zone during the puzzle — allowed / closed at once / a warning with a countdown
        field(t('ed.mini.leave'), h('select', {onchange: e => up(i, {leave: e.target.value === 'allow' ? undefined : e.target.value})},
          LEAVE_MODES.map(k => h('option', {value: k, selected: (m.leave || 'allow') === k}, t(`ed.mini.leave.${k}`)))), t('ed.mini.leave-hint')),
        m.leave === 'warn' ? field(t('ed.mini.leave-text'), h('textarea', {rows: 2, maxlength: String(LEAVE_LIMITS.text), value: m.leaveText || '', placeholder: t('play.mini.away'),
          onchange: e => up(i, {leaveText: e.target.value.trim() || undefined}, false)})) : null,
        m.leave === 'warn' ? field(t('ed.mini.leave-seconds'), h('input', {type: 'number', min: String(LEAVE_LIMITS.seconds[0]), max: String(LEAVE_LIMITS.seconds[1]), value: String(m.leaveSeconds ?? LEAVE_LIMITS.defaultSeconds),
          onchange: e => { const v = Math.round(Number(e.target.value)); up(i, {leaveSeconds: Number.isFinite(v) && v >= LEAVE_LIMITS.seconds[0] && v <= LEAVE_LIMITS.seconds[1] ? v : undefined}, false); }})) : null,
        h('div', {class: 'ed-field ed-mini-colours'}, h('span', {}, t('ed.mini.colours')),
          ...MINIGAME_COLOURS.map(role => h('label', {class: 'ed-mini-colour'},
            h('input', {type: 'color', value: colours[role] || MINI_DEFAULT_COLOURS[role], onchange: e => setColour(role, e.target.value)}), ' ', t(`ed.mini.colour.${role}`),
            colours[role] ? h('button', {type: 'button', class: 'button', title: t('ed.mini.colour.reset'), 'aria-label': t('ed.mini.colour.reset'), onclick: () => setColour(role, null)}, '↺') : null))),
        h('div', {class: 'ed-field ed-mini-actions'},
          h('button', {type: 'button', class: 'button primary', onclick: () => previewMini(m)}, t('ed.mini.preview')),
          field(t('ed.item.id'), h('input', {value: m.id, readonly: true}), t('ed.mini.id-hint')),
          h('button', {type: 'button', class: 'button danger', onclick: () => {
            const used = String(quest.script?.code || '').includes(`"${m.id}"`) || String(quest.script?.code || '').includes(`'${m.id}'`);
            if (used && !confirm(t('ed.mini.delete-used'))) return;
            setList(list.filter((_, j) => j !== i));
          }}, t('ed.mini.delete'))));
    };
    return [
      h('h2', {}, t('ed.minis')),
      h('p', {class: 'ed-note'}, t('ed.minis.hint')),
      h('ol', {class: 'ed-minis'}, list.map(card)),
      list.length < LIMITS.minigames ? h('button', {type: 'button', class: 'ed-add', onclick: () => {
        let n = list.length + 1; while (list.some(m => m.id === `mini${n}`)) n++;
        setList([...list, {id: `mini${n}`, kind: 'net', title: t('ed.mini.new', n)}]);
      }}, t('ed.mini.add')) : null,
    ];
  }
  // D-078 доп. (owner 14.12 13:33): a zone's state table — per story state its label, card text and buttons (a data-driven
  // state machine of an interactable: a door, a terminal). setZoneState switches it; the game and the preview draw it alike.
  const ZSTATES = ['new', 'active', 'done'];
  function zoneStatesEditor(z) {
    const id = z.id;
    const preview = h('button', {type: 'button', class: 'button', onclick: () => previewZone(id)}, t('ed.mini.preview'));
    if (!z.states) {
      return h('div', {class: 'ed-field'}, h('span', {}, t('ed.zst.title')), h('small', {}, t('ed.zst.hint')),
        h('div', {class: 'ed-row'}, h('button', {type: 'button', class: 'ed-add', onclick: () => updateZone(id, {states: {new: {}, active: {}, done: {}}})}, t('ed.zst.add')), preview));
    }
    const setState = (k, patch, re = false) => {
      const cur = {...(z.states[k] || {}), ...patch};
      for (const f of Object.keys(cur)) if (cur[f] === undefined) delete cur[f];
      updateZone(id, {states: {...z.states, [k]: cur}}, re);
    };
    const ruleOf = (k, c) => z.states[k]?.cmds?.[c];
    const setRule = (k, c, r) => {
      const cmds = {...(z.states[k]?.cmds || {})};
      if (r === undefined) delete cmds[c]; else cmds[c] = r;
      setState(k, {cmds: Object.keys(cmds).length ? cmds : undefined}, true);
    };
    const ruleCell = (k, c) => {
      const r = ruleOf(k, c.id);
      const kind = r === undefined ? '' : typeof r === 'object' ? (r.hand !== undefined ? 'hand' : 'off') : r;
      const handable = (quest.items || []).filter(i => !i.of && i.wear === 'hand');
      return h('td', {},
        h('select', {'aria-label': `${c.title} · ${t(`blk.zstate.${k}`)}`, onchange: e => {
          const v = e.target.value;
          setRule(k, c.id, v === '' ? undefined : v === 'off' ? {off: ''} : v === 'hand' ? {hand: handable[0]?.id || '', off: ''} : v);
        }}, ['', 'on', 'off', 'hidden', ...(handable.length || kind === 'hand' ? ['hand'] : [])].map(v => h('option', {value: v, selected: kind === v}, t(`ed.zst.rule.${v || 'default'}`)))),
        // D-079: available only with this thing (or class) in hand; else grey with the reason
        kind === 'hand' ? h('select', {'aria-label': t('ed.zst.hand'), onchange: e => setRule(k, c.id, {...r, hand: e.target.value})},
          handable.map(i => h('option', {value: i.id, selected: r.hand === i.id}, `${i.icon || '📦'} ${i.title || i.id}`))) : null,
        kind === 'off' || kind === 'hand' ? h('input', {value: r.off || '', maxlength: String(COMMAND_REASON_LIMIT), placeholder: t('ed.zst.reason'), 'aria-label': t('ed.zst.reason'),
          onchange: e => setRule(k, c.id, {...(r.hand !== undefined ? {hand: r.hand} : {}), off: e.target.value.trim()})}) : null);
    };
    return h('div', {class: 'ed-field'}, h('span', {}, t('ed.zst.title')), h('small', {}, t('ed.zst.hint')),
      h('table', {class: 'ed-zstates'},
        h('thead', {}, h('tr', {}, h('th', {}, ''), ZSTATES.map(k => h('th', {}, t(`blk.zstate.${k}`))))),
        h('tbody', {},
          h('tr', {}, h('th', {}, t('ed.zst.label')), ZSTATES.map(k => h('td', {}, h('input', {value: z.states[k]?.label || '', maxlength: String(LIMITS.command),
            placeholder: t(`blk.zstate.${k}`), oninput: e => setState(k, {label: e.target.value.trim() || undefined})})))),
          h('tr', {}, h('th', {}, t('ed.zst.text')), ZSTATES.map(k => h('td', {}, h('textarea', {rows: 3, maxlength: String(LIMITS.text), value: z.states[k]?.text ?? '',
            placeholder: z.text || '', oninput: e => setState(k, {text: e.target.value || undefined})})))),
          (z.commands || []).map(c => h('tr', {}, h('th', {}, c.title), ZSTATES.map(k => ruleCell(k, c)))))),
      h('div', {class: 'ed-row'}, preview,
        h('button', {type: 'button', class: 'button', onclick: () => { if (confirm(t('ed.zst.remove-ask'))) updateZone(id, {states: undefined}); }}, t('ed.zst.remove'))));
  }
  // «👁 Как увидит игрок» of a zone (D-078 доп.): the card the phone draws — the same engine function and the same
  // renderer — for each state, switched here only: a throwaway game state, nothing written to the quest or a game
  function previewZone(id) {
    let story = 'new';
    const z = () => (quest.zones || []).find(x => x.id === id);
    const close = () => box.remove();
    const note = h('small', {class: 'ed-zprev-note'}, t('ed.zprev.note'));
    const phone = h('div', {class: 'ed-zprev-phone ph-body'});
    const tabs = h('div', {class: 'ed-zprev-tabs', role: 'tablist'});
    const draw = () => {
      const zone = z();
      if (!zone) { close(); return; }
      tabs.replaceChildren(...ZSTATES.map(k => h('button', {type: 'button', role: 'tab', class: `button${k === story ? ' is-on' : ''}`, 'aria-selected': String(k === story),
        onclick: () => { story = k; note.textContent = t('ed.zprev.note'); draw(); }}, zone.states?.[k]?.label || t(`blk.zstate.${k}`))));
      const st = newGame(quest, 'preview');
      st.zones = {...(st.zones || {}), [id]: {inside: true, goodSince: null, shown: true, story}};
      st.cmds = {};
      const card = zoneCard(quest, st, zone);
      phone.replaceChildren(nearCard(card, ev => { note.textContent = t('ed.zprev.pressed', card.commands.find(c => c.id === ev.command)?.title || ev.command); }));
    };
    const box = h('div', {class: 'ed-mini-preview', role: 'dialog', 'aria-label': t('ed.mini.preview')},
      h('div', {class: 'ed-mini-preview-bar'}, h('b', {}, `${t('ed.mini.preview')} · ${z()?.title || id}`), h('button', {type: 'button', class: 'button', onclick: close}, t('ed.mini.preview-close'))),
      tabs, phone, note);
    document.body.append(box);
    draw();
  }
  // the player's own overlay (player/minigame.js) in a phone-sized frame over the editor; a new puzzle each time
  function previewMini(m) {
    const close = () => { syncMinigame(phone, null, () => {}); box.remove(); };
    const phone = h('div', {class: 'ed-mini-phone'});
    const box = h('div', {class: 'ed-mini-preview', role: 'dialog', 'aria-label': t('ed.mini.preview')},
      h('div', {class: 'ed-mini-preview-bar'}, h('b', {}, t('ed.mini.preview')), h('button', {type: 'button', class: 'button', onclick: close}, t('ed.mini.preview-close'))),
      phone);
    document.body.append(box);
    syncMinigame(phone, {name: 'preview', kind: m.kind, params: m.params || MINIGAMES[m.kind]?.params, seed: String(Math.floor(Math.random() * 1e9)),
      save: null, title: m.title, rules: m.rules || '', colours: m.colours || null}, ev => {
      if (ev.type === 'minigame-end') { box.querySelector('.ed-mini-preview-bar b').textContent = t(`ed.mini.preview-${ev.result}`); setTimeout(close, ev.result === 'solved' ? 1500 : 0); }
    });
  }

  function varsPanel() {
    const vars = quest.vars || [];
    const setVars = (list, props = true) => apply({...quest, vars: list}, {props});
    const parse = (kind, raw) => {
      const v = String(raw ?? '').trim();
      if (kind === 'number' || kind === 'counter') return v === '' ? 0 : Number(v);
      if (kind === 'bool') return /^(true|да|1|yes)$/i.test(v);
      if (kind === 'list') { if (!v) return []; if (v.startsWith('[')) { try { return JSON.parse(v); } catch { return []; } } return v.split(';').map(x => x.trim()).filter(Boolean); }
      return v || null;
    };
    const show = v => (v.kind === 'list' ? (v.initial || []).join('; ') : v.initial ?? '');
    return [
      h('h2', {}, t('ed.vars')),
      h('p', {class: 'ed-note'}, t('ed.vars.hint')),
      h('ol', {class: 'ed-vars'}, vars.map((v, i) => h('li', {},
        h('input', {value: v.id, 'aria-label': t('ed.var.id'), placeholder: 'money', maxlength: '40',
          onchange: e => setVars(vars.map((x, j) => (j === i ? {...x, id: e.target.value.trim()} : x)))}),
        h('select', {'aria-label': t('ed.var.kind'), onchange: e => setVars(vars.map((x, j) => (j === i ? {...x, kind: e.target.value, initial: parse(e.target.value, '')} : x)))},
          ['number', 'text', 'bool', 'list', 'flag', 'counter'].map(k => h('option', {value: k, selected: v.kind === k}, t(`ed.var.kind.${k}`)))),
        h('input', {value: String(show(v)), 'aria-label': t('ed.var.initial'), placeholder: t('ed.var.initial'),
          onchange: e => setVars(vars.map((x, j) => (j === i ? {...x, initial: parse(x.kind, e.target.value)} : x)), false)}),
        h('button', {type: 'button', class: 'button', 'aria-label': t('ed.var.delete'), title: t('ed.var.delete'),
          onclick: () => setVars(vars.filter((_, j) => j !== i))}, '×')))),
      h('button', {type: 'button', class: 'ed-add', onclick: () => {
        let n = vars.length + 1; while (vars.some(v => v.id === `var${n}`)) n++;
        setVars([...vars, {id: `var${n}`, kind: 'number', initial: 0}]);
      }}, t('ed.var.add')),
    ];
  }

  // «Панель игрока» (Free Play stage 4): the scenarist builds the player's indicators; a preview with start values
  function hudPanel() {
    const list = quest.hud || [];
    const setHud = (next, props = true) => apply({...quest, hud: next}, {props});
    const patch = (i, p) => setHud((quest.hud || []).map((x, j) => (j === i ? {...x, ...p} : x)));
    const refs = kind => kind === 'var' ? (quest.vars || []).map(v => [v.id, v.id])
      : kind === 'actPoints' || kind === 'actTime' ? E.activitiesOf(quest).map(a => [a.id, a.title || a.id])
      : kind === 'items' ? [['', t('ed.hud.any-item')], ...(quest.items || []).map(i => [i.id, i.of ? `${i.icon || '📦'} ${itemTitleOf(quest, i.id)}` : `${i.icon || '📦'} ${t('ed.hud.class', i.title || i.id)}`])]
      : kind === 'prop' ? (quest.items || []).filter(i => i.of).map(i => [i.id, `${i.icon || '📦'} ${itemTitleOf(quest, i.id)}`])
      : kind === 'distance' ? [...(quest.zones || []).map(z => [z.id, `◎ ${z.title || z.id}`]), ...(quest.characters || []).map(c => [c.id, `${c.icon || '🧑'} ${c.title || c.id}`]),
        ...(quest.items || []).filter(i => i.of).map(i => [i.id, `${i.icon || '📦'} ${itemTitleOf(quest, i.id)}`]), ...quest.nodes.filter(n => n.place).map(n => [n.id, n.title || n.id])] : null;
    const card = (ind, i) => {
      const s = ind.source || {};
      const options = refs(s.kind);
      return h('li', {class: 'ed-hud-item'},
        h('div', {class: 'ed-hud-row'},
          h('input', {class: 'ed-hud-icon', value: ind.icon || '', maxlength: String(HUD_LIMITS.icon), 'aria-label': t('ed.hud.icon'), placeholder: '❤️',
            onchange: e => patch(i, {icon: e.target.value.trim() || undefined})}),
          h('input', {value: ind.title || '', maxlength: String(HUD_LIMITS.title), 'aria-label': t('ed.hud.title'), placeholder: t('ed.hud.title'),
            onchange: e => patch(i, {title: e.target.value})}),
          h('button', {type: 'button', class: 'button', title: t('ed.up'), disabled: i === 0, onclick: () => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setHud(n); }}, '↑'),
          h('button', {type: 'button', class: 'button', title: t('ed.hud.delete'), 'aria-label': t('ed.hud.delete'), onclick: () => setHud(list.filter((_, j) => j !== i))}, '×')),
        h('label', {class: 'ed-field'}, h('span', {}, t('ed.hud.source')),
          h('select', {onchange: e => patch(i, {source: {kind: e.target.value, ref: refs(e.target.value)?.[0]?.[0] ?? ''}})},
            HUD_SOURCES.map(k => h('option', {value: k, selected: s.kind === k}, t(`ed.hud.src.${k}`))))),
        options ? h('label', {class: 'ed-field'}, h('span', {}, t(`ed.hud.ref.${s.kind}`)),
          h('select', {onchange: e => patch(i, {source: {...s, ref: e.target.value}})},
            options.length ? options.map(([v, l]) => h('option', {value: v, selected: (s.ref ?? '') === v}, l)) : h('option', {value: ''}, t('ed.hud.nothing'))))
          : h('label', {class: 'ed-field'}, h('span', {}, t('ed.hud.ref.timer')),
            h('input', {value: s.ref || '', placeholder: 'race', onchange: e => patch(i, {source: {...s, ref: e.target.value.trim()}})})),
        s.kind === 'prop' ? h('label', {class: 'ed-field'}, h('span', {}, t('ed.hud.prop')),
          h('input', {value: s.prop || '', placeholder: 'charge', onchange: e => patch(i, {source: {...s, prop: e.target.value.trim()}})})) : null,
        h('div', {class: 'ed-field'}, h('span', {}, t('ed.hud.show')),
          choice(t('ed.hud.show'), HUD_SHOWS.map(k => [k, t(`ed.hud.show.${k}`)]), ind.show || 'number',
            v => patch(i, {show: v, ...(v === 'bar' && !(ind.max > 0) ? {max: 100} : {})}))),
        h('div', {class: 'ed-hud-row'},
          (ind.show || 'number') === 'bar' ? field(t('ed.hud.max'), h('input', {type: 'number', min: '1', value: String(ind.max ?? 100),
            onchange: e => patch(i, {max: Number(e.target.value) > 0 ? Number(e.target.value) : 100})})) : null,
          ['number', 'bar'].includes(ind.show || 'number') ? field(t('ed.hud.low'), h('input', {type: 'number', value: ind.low ?? '', placeholder: '30',
            onchange: e => patch(i, {low: e.target.value === '' ? undefined : Number(e.target.value)})})) : null,
          field(t('ed.hud.color'), h('input', {type: 'color', value: ind.color || '#f2b544', onchange: e => patch(i, {color: e.target.value})}))),
        h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: ind.visible !== false, onchange: e => patch(i, {visible: e.target.checked ? undefined : false})}),
          ' ', t('ed.hud.visible')),
        h('small', {}, t('ed.hud.id', ind.id)));
    };
    let preview = null;
    try { preview = hudBar(viewOf(quest, newGame(quest, 'preview')).hud || [], Date.now()); } catch { preview = null; }
    return [
      h('h2', {}, t('ed.hud')),
      h('p', {class: 'ed-note'}, t('ed.hud.hint')),
      preview ? h('div', {class: 'ed-hud-preview'}, preview) : null,
      h('ol', {class: 'ed-hud'}, list.map(card)),
      list.length < HUD_LIMITS.indicators ? h('button', {type: 'button', class: 'ed-add', onclick: () => {
        let n = list.length + 1; while (list.some(x => x.id === `ind${n}`)) n++;
        const v = (quest.vars || []).find(x => ['number', 'counter'].includes(x.kind));
        setHud([...list, {id: `ind${n}`, title: v ? v.id : t('ed.hud.new'), source: v ? {kind: 'var', ref: v.id} : {kind: 'items', ref: ''}, show: 'number'}]);
      }}, t('ed.hud.add')) : null,
    ];
  }

  // --- saving ----------------------------------------------------------------------------------------------------
  function scheduleSave() {
    clearTimeout(saveTimer);
    showSave('pending');
    saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    if (!dirty) return saving;
    const snapshot = quest;
    dirty = false;
    showSave('saving');
    saving = saving.then(() => cloud.saveQuest(snapshot)).then(
      () => { dropBackup(snapshot.id); if (!dirty) showSave('saved'); syncParty({push: true}).catch(error => record('party.sync', errorData(error))); },
      error => {
        dirty = true; record('quest.save', errorData(error));
        keepBackup(snapshot); // the edits are not lost: they wait in this browser until a save succeeds
        showSave('error', `${error?.code || 'unknown'}${error?.message ? ` — ${String(error.message).slice(0, 160)}` : ''}`);
      });
    return saving;
  }

  // Unsaved edits are kept in this browser when the cloud refuses them (QER-006 2026-12-02) and offered on the next open.
  const backupKey = id => `qg-unsaved:${id}`;
  function keepBackup(q) { try { localStorage.setItem(backupKey(q.id), JSON.stringify({at: Date.now(), quest: q})); } catch { /* private mode */ } }
  function dropBackup(id) { try { localStorage.removeItem(backupKey(id)); } catch { /* private mode */ } }
  function readBackup(id) { try { return JSON.parse(localStorage.getItem(backupKey(id)) || 'null'); } catch { return null; } }
  function offerBackup() {
    const b = readBackup(quest.id);
    if (!b?.quest || b.quest.id !== quest.id) return;
    const box = h('div', {class: 'ed-note ed-backup', role: 'alert'}, t('ed.backup.found', new Date(b.at).toLocaleString('ru-RU')),
      h('div', {class: 'actions'},
        h('button', {type: 'button', class: 'button primary', onclick: () => { box.remove(); apply(b.quest, {props: true}); saveNow().then(() => location.reload()); }}, t('ed.backup.restore')),
        h('button', {type: 'button', class: 'button', onclick: () => { box.remove(); dropBackup(quest.id); }}, t('ed.backup.drop'))));
    ui.issues.prepend(box);
  }

  function showSave(state, code) {
    ui.save.dataset.state = state;
    ui.save.textContent = state === 'error' ? t('ed.save.error', code) : t(`ed.save.${state}`);
  }

  // --- left: task list -------------------------------------------------------------------------------------------
  function renderList() {
    ui.title.value !== quest.title && (ui.title.value = quest.title);
    const tasks = E.tasksOf(quest);
    const listNext = h('div');
    const taskRow = (tk, list) => {
      const i = tasks.indexOf(tk), k = list.indexOf(tk);
      const kinds = (tk.checks?.list || []).filter(c => c.kind !== 'gps').map(c => t(`ed.check.short.${c.kind}`));
      const sub = [hasPoint(tk) ? `${t(`show.${tk.show.mode}`)} · ${tk.place.radiusM} ${t('unit.m')}` : t('ed.no-point'), ...kinds].filter(Boolean).join(' · ');
      const row = h('li', {class: `ed-task${tk.id === selected ? ' is-selected' : ''}`},
        h('button', {type: 'button', class: 'ed-task-main', onpointerdown: pressSelect(tk.id), onclick: () => select(tk.id), 'aria-current': tk.id === selected ? 'true' : null},
          h('span', {class: 'ed-num'}, String(i + 1)),
          h('span', {class: 'ed-task-text'}, h('b', {}, tk.title || t('ed.untitled')), h('small', {}, sub))),
        tk.id === selected ? h('span', {class: 'ed-task-move'},
          h('button', {type: 'button', 'aria-label': t('ed.up'), title: t('ed.up'), disabled: k === 0,
            onclick: () => apply(E.moveTask(quest, tk.id, -1), {props: true})}, '↑'),
          h('button', {type: 'button', 'aria-label': t('ed.down'), title: t('ed.down'), disabled: k === list.length - 1,
            onclick: () => apply(E.moveTask(quest, tk.id, 1), {props: true})}, '↓')) : null);
      return row;
    };
    for (const a of E.activitiesOf(quest)) {
      const list = E.tasksOf(quest, a.id);
      const key = `act:${a.id}`, endKey = `end:${a.id}`;
      const fin = E.finishOf(quest, a.id);
      const head = h('button', {type: 'button', class: `ed-act-head${selected === key ? ' is-selected' : ''}`, onpointerdown: pressSelect(key), onclick: () => select(key),
        'aria-current': selected === key ? 'true' : null},
        h('b', {}, a.title || a.id), h('small', {}, [t(`ed.act.launch.${a.launch || 'auto'}`), t('ed.act.count', list.length),
          a.timeLimit ? t('ed.act.limit-short', Math.round(a.timeLimit / 6) / 10) : null, a.repeat ? t('ed.act.repeat-short') : null].filter(Boolean).join(' · ')));
      const finBtn = h('button', {type: 'button', class: fin ? `ed-finish${selected === endKey ? ' is-selected' : ''}` : 'ed-add ed-add-small',
        onclick: () => { if (!fin) { selected = endKey; apply(E.addFinish(quest, a.id, t('ed.finish.default')), {props: true}); return; } select(endKey); }});
      if (fin) finBtn.append(h('b', {}, `${fin.result === 'failed' ? '✖' : '🏁'} ${t('ed.finish')}`),
        h('small', {}, `${t(`ed.finish.result.${fin.result || 'done'}`)} · ${fin.text || ''}${fin.ends ? ` · ${t('ed.finish.ends-short')}` : ''}`));
      else finBtn.append(t('ed.finish.add'));
      listNext.append(h('section', {class: 'ed-act'}, head, h('ol', {class: 'ed-tasks'}, list.map(tk => taskRow(tk, list))),
        h('button', {type: 'button', class: 'ed-add ed-add-small', onclick: () => addTask(undefined, a.id)}, t('ed.add')), finBtn));
    }
    const loose = tasks.filter(tk => !E.activitiesOf(quest).some(a => a.id === tk.activity));
    if (loose.length) listNext.append(h('section', {class: 'ed-act'}, h('p', {class: 'ed-note'}, t('ed.act.loose')),
      h('ol', {class: 'ed-tasks'}, loose.map(tk => taskRow(tk, loose)))));
    const st = quest.settings || {};
    ui.settings.className = `ed-finish ed-settings${selected === 'settings' ? ' is-selected' : ''}`;
    ui.settings.textContent = '';
    ui.settings.append(h('b', {}, t('ed.settings')), h('small', {}, [st.fog === 'on' ? t('ed.fog.short') : null, st.contact ? t('ed.contact-set') : t('ed.contact-missing')].filter(Boolean).join(' · ')));
    ui.areaBtn.className = `ed-finish ed-settings${selected === 'area' ? ' is-selected' : ''}`;
    ui.areaBtn.textContent = '';
    const open = (st.areaOrders || []).filter(o => !ORDER_DONE.includes(o.status)).length;
    ui.areaBtn.append(h('b', {}, t('ed.area')), h('small', {}, [connectedIds(quest).length ? t('ed.area.count', connectedIds(quest).length) : t('ed.area.none-short'),
      open ? t('ed.area.open', open) : null].filter(Boolean).join(' · ')));
    ui.vars.className = `ed-finish ed-settings${selected === 'vars' ? ' is-selected' : ''}`;
    ui.vars.textContent = '';
    ui.vars.append(h('b', {}, t('ed.vars')), h('small', {}, (quest.vars || []).map(v => v.id).join(', ') || t('ed.vars.none')));
    ui.hud.className = `ed-finish ed-settings${selected === 'hud' ? ' is-selected' : ''}`;
    ui.hud.textContent = '';
    ui.hud.append(h('b', {}, t('ed.hud')), h('small', {}, (quest.hud || []).map(x => `${x.icon || ''}${x.title}`).join(', ') || t('ed.hud.none')));
    ui.minis.className = `ed-finish ed-settings${selected === 'minis' ? ' is-selected' : ''}`;
    ui.minis.textContent = '';
    ui.minis.append(h('b', {}, t('ed.minis')), h('small', {}, (quest.minigames || []).map(m => m.title || m.id).join(', ') || t('ed.minis.none')));
    const itemsNext = h('div');
    // classes, each with its instances under it (item classes, 2026-12-06)
    for (const c of itemClasses()) {
      const row = (it, sub) => {
        const key = `item:${it.id}`;
        return h('li', {class: `ed-task${sub ? ' ed-inst' : ''}${selected === key ? ' is-selected' : ''}`},
          h('button', {type: 'button', class: 'ed-task-main', onpointerdown: pressSelect(key), onclick: () => select(key), 'aria-current': selected === key ? 'true' : null},
            h('span', {class: 'ed-num ed-icon'}, it.icon || c.icon || '📦'),
            h('span', {class: 'ed-task-text'}, h('b', {}, it.title || c.title || it.id),
              h('small', {}, sub ? itemWhereText(it) : t('ed.class.short', instancesOf(c.id).length)))));
      };
      itemsNext.append(row(c, false), ...instancesOf(c.id).map(i => row(i, true)));
    }
    const charsNext = h('div');
    for (const c of quest.characters || []) {
      const key = `char:${c.id}`;
      charsNext.append(h('li', {class: `ed-task${selected === key ? ' is-selected' : ''}`},
        h('button', {type: 'button', class: 'ed-task-main', onpointerdown: pressSelect(key), onclick: () => select(key), 'aria-current': selected === key ? 'true' : null},
          h('span', {class: 'ed-num ed-icon'}, c.icon || '🧑'),
          h('span', {class: 'ed-task-text'}, h('b', {}, c.title || c.id),
            h('small', {}, [c.dialog?.trim() ? t('ed.char.has-dialog') : null, (c.commands || []).map(x => x.title).join(', ') || (c.dialog?.trim() ? null : t('ed.char.no-commands')), c.visible === false ? t('ed.char.hidden-short') : null].filter(Boolean).join(' · '))))));
    }
    const zonesNext = h('div');
    for (const z of quest.zones || []) {
      const key = `zone:${z.id}`;
      zonesNext.append(h('li', {class: `ed-task${selected === key ? ' is-selected' : ''}`},
        h('button', {type: 'button', class: 'ed-task-main', onpointerdown: pressSelect(key), onclick: () => select(key), 'aria-current': selected === key ? 'true' : null},
          h('span', {class: 'ed-num ed-icon'}, '◎'),
          h('span', {class: 'ed-task-text'}, h('b', {}, z.title || z.id), h('small', {}, zoneText(z))))));
    }
      // Keep the rows that did not change (the «skip an unchanged render» of UI frameworks): an edit committed on blur
    // re-renders the tree between the mousedown and the mouseup of the next click, and a replaced row would lose that
    // click — the panel would stay on the old object (owner's video 2026-12-11: two overlapping zones).
    for (const [el, next] of [[ui.list, listNext], [ui.items, itemsNext], [ui.chars, charsNext], [ui.zones, zonesNext]]) {
      if (el.innerHTML !== next.innerHTML) el.replaceChildren(...next.childNodes);
    }
}

  // --- center: map -----------------------------------------------------------------------------------------------
  function renderHint() {
    const tk = task(selected);
    const n = E.tasksOf(quest).indexOf(tk) + 1;
    ui.hint.textContent = tk && !hasPoint(tk) ? t('ed.hint.place', n)
      : objects?.shown ? t('ed.hint.objects') : t('ed.hint.add');
  }

  function onMapClick(e) {
    // A click inside a control whose buttons were just redrawn (layer panel) arrives with a detached target: not a map click.
    // a click of the drawing tool (or the one that just finished a shape), not «what to put here»
    if (map.pm?.globalDrawModeEnabled?.() || drawingNow || Date.now() - drawnAt < 400) return;
    const target = e.originalEvent?.target;
    if (target && (!ui.mapBox.contains(target) || target.closest?.('.leaflet-control'))) return;
    const point = {lat: E.round(e.latlng.lat), lon: E.round(e.latlng.lng)};
    if (picked) { picked = null; objects?.select(null); }
    const tk = task(selected);
    if (tk && !hasPoint(tk)) apply(E.updateTask(quest, tk.id, {place: point}), {props: true});
    else placeMenu(e.latlng);
  }

  // Every layer of the panel has its own Leaflet pane: z-index = place in the panel, opacity, display.
  function paneOf(id) {
    if (!panes[id]) {
      const name = id === 'objects' ? 'qg-objects' : `qg-${id.replace(/[^\w-]/g, '-')}`;
      if (!map.getPane(name)) map.createPane(name);
      panes[id] = {name, renderer: ['objects', 'base', 'ofm'].includes(id) ? null : L.svg({pane: name, padding: 0.5})};
    }
    return panes[id];
  }

  function renderMap() {
    if (!map) return;
    syncStack();
    for (const layer of drawn) layer.remove();
    drawn = [];
    const add = layer => { drawn.push(layer.addTo(map)); return layer; };
    // «🚩 Старт игрока» — where the lab puts its virtual players (lab only: a real player appears anywhere)
    const flag = quest.settings?.labStart;
    if (Number.isFinite(flag?.lat)) {
      const fm = add(L.marker([flag.lat, flag.lon], {draggable: true, title: t('ed.lab-start'),
        icon: L.divIcon({className: 'ed-flag', html: '🚩', iconSize: [28, 28], iconAnchor: [6, 26]})}));
      fm.on('dragend', () => { const ll = fm.getLatLng(); apply(E.setSettings(quest, {labStart: {lat: E.round(ll.lat), lon: E.round(ll.lng)}}), {props: true}); });
    }
    const tasks = E.tasksOf(quest);
    const line = [];          // every task point (to fit the map)
    const routes = new Map(); // Free Play stage 2: one route per activity
    tasks.forEach((tk, i) => {
      if (!hasPoint(tk)) return;
      const {name: pane, renderer} = paneOf(taskLayer(tk.id));
      const at = [tk.place.lat, tk.place.lon];
      line.push(at);
      if (tk.activity) routes.set(tk.activity, [...(routes.get(tk.activity) || []), at]);
      const isSel = tk.id === selected;
      const follow = [];
      if (byContour(tk.place)) {
        const sh = tk.place.shape;
        add(L.polygon(zonePieces(sh, zoneRadius(tk.place)), {pane, renderer, stroke: false, fillColor: '#f2b544', fillOpacity: 0.12, fillRule: 'nonzero', interactive: false}));
        add(L.polyline(zoneOutline(sh, zoneRadius(tk.place)), {pane, renderer, color: '#9a6a0e', weight: 1.5, dashArray: '4 6', interactive: false}));
        const tshape = add(sh.type === 'area'
          ? L.polygon(sh.rings, {pane, renderer, color: '#c98a12', weight: isSel ? 3 : 2, fillColor: '#f2b544', fillOpacity: isSel ? 0.3 : 0.18, interactive: false})
          : L.polyline(sh.path, {pane, renderer, color: '#c98a12', weight: isSel ? 4 : 3, interactive: false}));
        if (isSel && sh.type === 'area') editForm(tk.id, tk.place, null, tshape, place => apply(E.updateTask(quest, tk.id, {place}), {props: true}));
      } else {
        follow.push(add(L.circle(at, {pane, renderer, radius: tk.place.radiusM + tk.place.playerRadiusM, color: '#9a6a0e', weight: 1.5, dashArray: '4 6', fill: false, interactive: false})));
        const tbody = add(L.circle(at, {pane, renderer, radius: tk.place.radiusM, color: '#c98a12', weight: isSel ? 3 : 2, fillColor: '#f2b544', fillOpacity: isSel ? 0.3 : 0.18, interactive: false}));
        follow.push(tbody);
        if (isSel) editForm(tk.id, tk.place, tbody, null, place => apply(E.updateTask(quest, tk.id, {place}), {props: true}));
      }
      const marker = add(L.marker(at, {
        pane, zIndexOffset: PIN_Z, draggable: true, keyboard: true, title: tk.title || t('ed.untitled'), alt: `${i + 1}`,
        icon: L.divIcon({className: '', html: `<span class="ed-pin${isSel ? ' is-selected' : ''}"><b>${i + 1}</b></span>`, iconSize: [34, 34], iconAnchor: [17, 34]}),
      }));
      marker.on('click', () => select(tk.id));
      followPin(marker, follow);
      marker.on('dragend', () => {
        const ll = marker.getLatLng();
        selected = tk.id;
        // A moved contour task is a circle at the new point now (its object stayed where it was).
        apply(E.updateTask(quest, tk.id, {place: {lat: E.round(ll.lat), lon: E.round(ll.lng), kind: 'circle', shape: undefined}}), {props: true});
      });
    });
    for (const c of quest.characters || []) {
      const {name: pane, renderer} = paneOf('zones');
      const cp = c.place;
      const isSel = selected === `char:${c.id}`;
      const cstyle = {pane, renderer, color: '#a61e4d', weight: isSel ? 3 : 1.5, fillColor: '#e64980', fillOpacity: isSel ? 0.2 : 0.08,
        dashArray: c.visible === false ? '3 5' : null, interactive: false};
      // the place itself + the GPS margin, dashed — like zones and tasks; a character may stand by an object's contour too
      if (byContour(cp)) {
        if (editing !== `char:${c.id}` || cp.shape.type !== 'area') add(cp.shape.type === 'area' ? L.polygon(cp.shape.rings, cstyle) : L.polyline(cp.shape.path, {...cstyle, weight: cstyle.weight + 2}));
        add(L.polyline(zoneOutline(cp.shape, zoneRadius(cp)), {pane, renderer, color: '#a61e4d', weight: 1.5, dashArray: '4 6', interactive: false}));
      }
      const cring = byContour(cp) ? null : add(L.circle([cp.lat, cp.lon], {pane, renderer, radius: zoneRadius(cp), color: '#a61e4d', weight: 1.5, dashArray: '4 6', fill: false, interactive: false}));
      const cbody = byContour(cp) ? null : add(L.circle([cp.lat, cp.lon], {...cstyle, radius: cp.radiusM}));
      editForm(`char:${c.id}`, cp, cbody, editing === `char:${c.id}` && cp.shape?.type === 'area' ? add(L.polygon(cp.shape.rings, {...cstyle, fillOpacity: 0})) : null, place => updateChar(c.id, {place}));
      const cm = add(L.marker([cp.lat, cp.lon], {pane, zIndexOffset: PIN_Z, draggable: true, keyboard: true, title: c.title || c.id,
        icon: L.divIcon({className: '', html: `<span class="ed-char-pin${isSel ? ' is-selected' : ''}">${c.icon || '🧑'}</span>`, iconSize: [30, 30], iconAnchor: [15, 15]})}));
      cm.on('click', () => select(`char:${c.id}`));
      followPin(cm, [cring, cbody]);
      // the place as it is now (a field may have been committed since this pin was drawn), moved to the new point
      cm.on('dragend', () => { const ll = cm.getLatLng(); selected = `char:${c.id}`;
        const now = (quest.characters || []).find(x => x.id === c.id)?.place || cp;
        updateChar(c.id, {place: {...now, ...(byContour(now) ? {...circlePlace(now), radiusM: 20} : {}), lat: E.round(ll.lat), lon: E.round(ll.lng)}}); });
    }
    for (const z of quest.zones || []) {
      const {name: pane, renderer} = paneOf('zones');
      const isSel = selected === `zone:${z.id}`;
      const zp = z.place;
      const style = {pane, renderer, color: '#2a6fb0', weight: isSel ? 3 : 2, fillColor: '#5b9bd5', fillOpacity: isSel ? 0.25 : 0.12};
      const pick = layer => { layer.on('click', () => select(`zone:${z.id}`)); return layer; };
      let body, ring = null;
      if (byContour(zp)) {
        add(L.polyline(zoneOutline(zp.shape, zoneRadius(zp)), {pane, renderer, color: '#2a6fb0', weight: 1.5, dashArray: '4 6', interactive: false}));
        body = add(pick(zp.shape.type === 'area' ? L.polygon(zp.shape.rings, style) : L.polyline(zp.shape.path, {...style, weight: isSel ? 5 : 4})));
        // a line zone (street, path, river) carries its title along itself (Leaflet.TextPath)
        if (plugins && zp.shape.type === 'line' && body.setText && z.title) {
          body.setText(z.title, {center: true, offset: -6, attributes: {fill: '#1d4f80', 'font-size': '13', 'font-weight': '600'}});
        }
      } else {
        ring = add(L.circle([zp.lat, zp.lon], {pane, renderer, radius: zp.radiusM + zp.playerRadiusM, color: '#2a6fb0', weight: 1.5, dashArray: '4 6', fill: false, interactive: false}));
        body = add(pick(L.circle([zp.lat, zp.lon], {...style, radius: zp.radiusM})));
      }
      // «Править форму»: the corners (or the radius) of the selected zone move; one outer ring, no holes
      if (isSel) editForm(`zone:${z.id}`, zp, byContour(zp) ? null : body, byContour(zp) ? body : null, place => updateZone(z.id, {place}));
      const zm = add(L.marker([zp.lat, zp.lon], {pane, zIndexOffset: PIN_Z, draggable: true, keyboard: true, title: z.title || z.id,
        icon: L.divIcon({className: '', html: `<span class="ed-zone-pin${isSel ? ' is-selected' : ''}">◎</span>`, iconSize: [26, 26], iconAnchor: [13, 13]})}));
      zm.on('click', () => select(`zone:${z.id}`));
      followPin(zm, byContour(zp) ? [] : [ring, body]);
      // a moved contour zone becomes a circle at the new point (its object stayed where it was)
      zm.on('dragend', () => { const ll = zm.getLatLng(); selected = `zone:${z.id}`;
        const now = (quest.zones || []).find(x => x.id === z.id)?.place || zp;
        updateZone(z.id, {place: {...now, ...(byContour(now) ? {...circlePlace(now), radiusM: ZONE_DEFAULTS.radiusM} : {}), lat: E.round(ll.lat), lon: E.round(ll.lng)}}); });
    }
    // K3.3: what Broker would build for the new order — the real rectangle (rounded outwards), red dashed
    if (draft?.estimate?.bbox || draft?.bbox) {
      const b = draft.estimate?.bbox || draft.bbox;
      const {name: pane, renderer} = paneOf('zones');
      add(L.rectangle([[b.south, b.west], [b.north, b.east]], {pane, renderer, color: '#c92a2a', weight: 2, dashArray: '10 6', fill: false, interactive: false}));
    }
    for (const route of routes.values()) {
      if (route.length < 2) continue;
      const {name: pane, renderer} = paneOf('route');
      add(L.polyline(route, {pane, renderer, color: '#14231c', weight: 2.5, dashArray: '8 8', interactive: false}));
      // arrows show the order of play (Leaflet.PolylineDecorator)
      if (plugins && window.L.polylineDecorator) {
        add(window.L.polylineDecorator(route, {patterns: [{offset: 40, repeat: 120, symbol: window.L.Symbol.arrowHead({pixelSize: 10,
          pathOptions: {pane, renderer, color: '#14231c', fillOpacity: 0.85, weight: 0, interactive: false}})}]}));
      }
    }
    texts?.setGame(gameTexts(quest, world?.byKey));
    if (!fitted && line.length) {
      fitted = true;
      map.fitBounds(L.latLngBounds(line).pad(0.3), {maxZoom: 17});
    }
  }

  async function startMap() {
    try {
      L = await leaflet();
    } catch (error) {
      record('map.load', errorData(error));
      ui.mapBox.textContent = t('ed.map-error');
      return;
    }
    map = L.map(ui.mapBox, {zoomControl: true, maxZoom: 20}).setView([START_VIEW.lat, START_VIEW.lon], START_VIEW.zoom);
    osmTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      pane: paneOf('base').name, maxZoom: 20, maxNativeZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });
    objects = createObjectLayer(L, map, {onHover: showHover, onPick: pickObject});
    // D-066: the same object layer for OpenFreeMap tiles — its own pane in the layer panel
    ofm = createObjectLayer(L, map, {onHover: showHover, onPick: pickObject, pane: paneOf('ofm').name, minZoom: OFM_MIN_VIEW_ZOOM});
    ofmLoader = createOfmLoader();
    // D-105: the Geohash grid — the studio's light look; its pane is a layer of the panel like any other
    gridLayer = createGridLayer(L, map, {style: () => GRID_PRESETS.day, pane: paneOf('grid').name});
    map.on('moveend', () => loadOfm());
    // Task pins (34×34, standing on their point): real names keep clear of them, game names where they can.
    texts = createTextLayer(L, map, {obstacles: () => E.tasksOf(quest).filter(hasPoint).map(tk => {
      const p = map.latLngToContainerPoint([tk.place.lat, tk.place.lon]);
      return {x: p.x, y: p.y - 17, hw: 17, hh: 17, a: 0};
    })});
    addLayerControl();
    map.on('click', onMapClick);
    startDrawTools();
    startMapPlugins();
    watchOrders();
    map.on('zoomend', () => { renderHint(); renderAreaStatus(); });
    renderMap();
    applyLayers();
    setTimeout(() => map.invalidateSize(), 0);
    loadAreas();
  }

  // --- K3.2 drawing tools (Leaflet-Geoman free, Russian UI): a drawn polygon / rectangle / circle becomes a zone;
  // «Править форму» moves the corners of the selected zone. Loaded after the map; the map never waits for it.
  async function startDrawTools() {
    let ok = false;
    try { ok = await loadGeoman(); } catch (error) { record('map.geoman', errorData(error)); }
    // Geoman attaches itself to maps created after it loaded (an init hook); ours already exists — attach by hand.
    if (ok && map && !map.pm && window.L?.PM?.Map) map.pm = new window.L.PM.Map(map);
    if (!ok || !map?.pm) return;
    geoman = true;
    try { map.pm.setLang('ru'); } catch { /* the English tooltips stay */ }
    map.pm.addControls({position: 'topleft', drawMarker: false, drawCircleMarker: false, drawPolyline: false, drawText: false,
      drawPolygon: true, drawRectangle: true, drawCircle: true, editMode: false, dragMode: false, cutPolygon: false,
      removalMode: false, rotateMode: false});
    map.pm.setGlobalOptions({snappable: true, snapDistance: 15, allowSelfIntersection: false});
    map.on('pm:drawstart', () => { drawingNow = true; });
    map.on('pm:drawend', () => { drawingNow = false; drawnAt = Date.now(); });
    map.on('pm:create', e => {
      if (drawingArea) { drawingArea = false; const b = bboxOf(e.layer.getBounds()); e.layer.remove(); if (b) estimateDraft(b); return; }
      const place = placeOfLayer(e.shape, e.layer);
      const centre = e.layer.getBounds?.().getCenter?.() || e.layer.getLatLng?.();
      e.layer.remove();
      // a drawn form asks what it is — like a click on the map (owner 2026-12-06)
      if (place && centre) placeMenu(centre, place, true);
    });
    ui.mapBox.dataset.draw = '1';
  }

  async function startMapPlugins() {
    try { await loadMapPlugins(); } catch (error) { record('map.plugins', errorData(error)); return; }
    const W = window.L;
    if (!map || !W) return;
    if (W.Control?.FullScreen) map.addControl(new W.Control.FullScreen({position: 'topleft', title: t('ed.map.fullscreen'), titleCancel: t('ed.map.fullscreen-off')}));
    if (W.Control?.MiniMap) {
      const tiles = W.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 16, attribution: ''});
      new W.Control.MiniMap(tiles, {position: 'bottomleft', toggleDisplay: true, zoomLevelOffset: -5, width: 140, height: 120,
        strings: {hideText: t('ed.map.minimap-hide'), showText: t('ed.map.minimap-show')}}).addTo(map);
    }
    plugins = true;
    renderMap();
  }

  // «Править форму на карте» for any object (owner 2026-12-06): the circle's radius / centre or the one-ring form's corners
  function editForm(key, p, circle, polygon, setPlace) {
    if (!geoman || editing !== key) return;
    const layer = circle || polygon;
    if (!layer?.pm || (polygon && !(p.shape?.type === 'area' && p.shape.rings.length === 1))) return;
    layer.setStyle?.({interactive: true});
    layer.pm.enable({allowSelfIntersection: false, snappable: true});
    layer.on('pm:edit', () => {
      const next = placeOfLayer(circle ? 'Circle' : 'Polygon', layer);
      if (next) setPlace({...p, ...next, ...(circle ? {radiusM: next.radiusM, kind: 'circle', shape: undefined} : {})});
    });
  }
  function placeOfLayer(shape, layer) {
    if (shape === 'Circle') { const c = layer.getLatLng(); return drawnCircle(c.lat, c.lng, layer.getRadius()); }
    const ring = layer.getLatLngs?.()[0];
    return Array.isArray(ring) ? drawnArea(ring.map(p => [p.lat, p.lng])) : null;
  }

  // --- layer panel (Photoshop-style: show/hide, up/down, opacity) ---------------------------------------------------
  function syncStack() {
    const next = normalizeStack(stack, E.tasksOf(quest).map(tk => tk.id));
    const changed = JSON.stringify(next) !== JSON.stringify(stack);
    stack = next;
    renderLayers(); // names follow task titles and numbers
    if (changed) applyLayers();
  }

  function changeStack(next) {
    stack = next;
    saveStack(quest.id, stack);
    renderLayers();
    applyLayers();
  }

  function layerName(id) {
    if (!isTaskLayer(id)) return t(`ed.layer.${id}`);
    const tasks = E.tasksOf(quest);
    const i = tasks.findIndex(tk => taskLayer(tk.id) === id);
    return `${t('ed.task-n', i + 1)} · ${tasks[i]?.title || t('ed.untitled')}`;
  }

  function applyLayers() {
    if (!map) return;
    const z = zIndexes(stack);
    for (const e of stack) {
      const pane = map.getPane(paneOf(e.id).name);
      pane.style.zIndex = String(z[e.id]);
      pane.style.opacity = String(e.opacity);
      if (e.id === 'base') {
        if (e.visible && !map.hasLayer(osmTiles)) osmTiles.addTo(map);
        if (!e.visible && map.hasLayer(osmTiles)) osmTiles.remove();
      } else if (e.id === 'objects') { objects.setVisible(e.visible); texts.setShowReal(e.visible); }
      else if (e.id === 'ofm') { ofm.setVisible(e.visible); if (e.visible) loadOfm(); }
      else if (e.id === 'grid') gridLayer.set(e.visible);
      else pane.style.display = e.visible ? '' : 'none';
    }
    const base = stack.find(e => e.id === 'base');
    const obj = stack.find(e => e.id === 'objects');
    const baseShown = Boolean(base?.visible && base.opacity > 0);
    ui.mapBox.classList.toggle('no-tiles', !baseShown);
    // Objects lying right on the picture get thin fills so the picture stays readable.
    objects.setOverlay(baseShown && stack.indexOf(obj) < stack.indexOf(base));
    // ODbL: the objects are OSM data too — keep the credit when the plain map is switched off.
    const credit = t('ed.objects.credit');
    map.attributionControl.removeAttribution(credit);
    if (obj?.visible && !baseShown) map.attributionControl.addAttribution(credit);
    map.attributionControl.removeAttribution(OFM_CREDIT);
    if (stack.find(e => e.id === 'ofm')?.visible) map.attributionControl.addAttribution(OFM_CREDIT);
    renderHint(); renderAreaStatus();
  }

  function renderLayers() {
    if (!ui.layerList) return;
    ui.layerList.textContent = '';
    stack.forEach((e, i) => {
      const name = layerName(e.id);
      const task = isTaskLayer(e.id) ? e.id.slice(5) : null;
      ui.layerList.append(h('li', {class: `ed-layer${task && task === selected ? ' is-selected' : ''}${e.visible ? '' : ' is-hidden'}`},
        h('input', {type: 'checkbox', checked: e.visible, 'aria-label': t('ed.layer.show', name), title: t('ed.layer.show', name),
          onchange: ev => changeStack(setLayer(stack, e.id, {visible: ev.target.checked}))}),
        task ? h('button', {type: 'button', class: 'ed-layer-name linklike', title: name, onclick: () => select(task)}, name)
          : h('span', {class: 'ed-layer-name', title: name}, name),
        h('span', {class: 'ed-layer-move'},
          h('button', {type: 'button', 'aria-label': t('ed.layer.up', name), title: t('ed.layer.up', name), disabled: i === 0,
            onclick: () => changeStack(moveLayer(stack, e.id, -1))}, '↑'),
          h('button', {type: 'button', 'aria-label': t('ed.layer.down', name), title: t('ed.layer.down', name), disabled: i === stack.length - 1,
            onclick: () => changeStack(moveLayer(stack, e.id, 1))}, '↓')),
        h('input', {type: 'range', class: 'ed-layer-opacity', min: '0', max: '100', step: '5', value: String(Math.round(e.opacity * 100)),
          'aria-label': t('ed.layer.opacity', name), title: t('ed.layer.opacity-value', Math.round(e.opacity * 100)),
          oninput: ev => {
            stack = setLayer(stack, e.id, {opacity: Number(ev.target.value) / 100});
            ev.target.title = t('ed.layer.opacity-value', ev.target.value);
            applyLayers();
          },
          onchange: () => saveStack(quest.id, stack)})));
    });
  }

  function addLayerControl() {
    ui.layerList = h('ol', {class: 'ed-layer-list'});
    ui.areaStatus = h('small', {class: 'ed-area-status', role: 'status'});
    ui.areaList = h('div', {class: 'ed-area-list'});
    const body = h('div', {class: 'ed-layers-body'}, ui.layerList, ui.areaStatus, ui.areaList);
    const head = h('button', {type: 'button', class: 'ed-layers-head', 'aria-expanded': 'true', onclick: () => {
      body.hidden = !body.hidden;
      head.setAttribute('aria-expanded', String(!body.hidden));
    }}, t('ed.layers'));
    const box = h('div', {class: 'ed-layers leaflet-bar'}, head, body);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    const Control = L.Control.extend({onAdd: () => box});
    new Control({position: 'topright'}).addTo(map);
    ui.hover = h('div', {class: 'ed-hover', hidden: true});
    L.DomEvent.disableClickPropagation(ui.hover);
    const Hover = L.Control.extend({onAdd: () => ui.hover});
    new Hover({position: 'bottomleft'}).addTo(map);
    renderLayers();
  }

  function renderAreaStatus() {
    if (!ui.areaStatus) return;
    let text = '';
    if (areaState === 'loading') text = t('ed.objects.loading');
    else if (areaState === 'error') text = t('ed.objects.error', areaError);
    else if (areaState === 'none') text = t('ed.objects.none');
    else if (areaState === 'ready') {
      text = !stack.find(e => e.id === 'objects')?.visible ? t('ed.objects.off')
        : map.getZoom() < OBJECTS_MIN_ZOOM ? t('ed.objects.zoom')
        : t('ed.objects.ready', world.count.toLocaleString('ru-RU'));
    }
    // D-066: the OpenFreeMap layer's own state line
    const ofmOn = stack.find(e => e.id === 'ofm')?.visible;
    const ofmText = !ofmOn ? '' : ofmState === 'zoom' ? t('ed.ofm.zoom') : ofmState === 'loading' ? t('ed.ofm.loading')
      : ofmState === 'error' ? t('ed.ofm.error') : ofmState.startsWith('ok:') ? t('ed.ofm.ready', Number(ofmState.slice(3)).toLocaleString('ru-RU')) : '';
    ui.areaStatus.textContent = [text, ofmText].filter(Boolean).join(' · ');
    ui.areaList.textContent = '';
    const aliases = quest.settings?.areaAliases || {};
    ui.areaList.append(...(areas.length ? [h('span', {}, t('ed.objects.areas')), ...areas.map(a =>
      h('button', {type: 'button', class: 'linklike', onclick: () => fitArea(a, true)}, aliases[a.id] || a.name))] : []),
    h('button', {type: 'button', class: 'linklike', onclick: () => select('area')}, t('ed.area.all')));
  }

  function fitArea(a, mark = false) {
    const b = [[a.bbox.south, a.bbox.west], [a.bbox.north, a.bbox.east]];
    map.fitBounds(b, {maxZoom: 17});
    if (!mark) return;
    areaMark?.remove();
    areaMark = window.L.rectangle(b, {color: '#f2b544', weight: 3, dashArray: '10 6', fill: false, interactive: false}).addTo(map);
    setTimeout(() => { areaMark?.remove(); areaMark = null; }, 6000);
  }
  // connect / disconnect an area: the quest keeps the list; Broker keeps the data
  function connectArea(id, on = true) {
    apply(withArea(quest, id, on), {props: true});
    loadAreas();
  }

  async function loadAreas() {
    areaState = 'loading'; renderAreaStatus();
    try {
      catalog = await areaSource.list();
      const ids = connectedIds(quest);
      areas = ids.map(id => catalog.find(a => a.id === id)).filter(Boolean);
      const hidden = hiddenAreas();
      const shown = areas.filter(a => !hidden.has(a.id));
      if (!shown.length) {
        world = {byKey: new Map(), relations: new Map(), count: 0};
        objects.setObjects([]);
        areaState = 'none'; renderAreaStatus(); renderProps(); return;
      }
      const loaded = await Promise.all(shown.map(a => areaSource.load(a.id)));
      shown.forEach((a, i) => areaInfo.set(a.id, {count: loaded[i].objects.length, dataTimestamp: loaded[i].area?.dataTimestamp || null}));
      if (!map) return; // the screen was closed meanwhile
      const all = new Map();
      const relations = new Map();
      for (const part of loaded) {
        for (const o of part.objects) if (!all.has(o.key)) all.set(o.key, o);
        for (const [k, r] of part.relations) relations.set(k, r);
      }
      world = {byKey: all, relations, count: all.size};
      objects.setObjects([...all.values()]);
      texts.setReal(realTexts([...all.values()]));
      texts.setGame(gameTexts(quest, all));
      areaState = 'ready';
      // A fresh quest has no points yet: start where the objects are.
      if (!E.tasksOf(quest).some(hasPoint)) { fitted = true; fitArea(shown[0]); }
      if (selected === 'area') renderProps();
    } catch (error) {
      record('map.areas', errorData(error));
      areaError = error?.code || error?.message?.split(':')[0] || 'unknown';
      areaState = 'error';
    }
    renderAreaStatus(); renderHint();
  }

  // D-066: the OpenFreeMap tiles of the view (zoom ≥ 16), read on demand; a failure shows in the layer hint
  let ofmBusy = false;
  async function loadOfm() {
    if (!map || !ofm || !stack.find(e => e.id === 'ofm')?.visible) return;
    if (map.getZoom() < OFM_MIN_VIEW_ZOOM) { ofmState = 'zoom'; renderAreaStatus(); return; }
    if (ofmBusy) return;
    ofmBusy = true; ofmState = 'loading'; renderAreaStatus();
    const b = map.getBounds();
    try {
      const list = await ofmLoader.load({south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast()});
      ofm?.setObjects(list);
      ofmState = `ok:${list.length}`;
    } catch (error) {
      ofmState = 'error';
      record('map.ofm', errorData(error));
    } finally { ofmBusy = false; renderAreaStatus(); }
  }

  function showHover(o) {
    if (!ui.hover) return;
    ui.hover.hidden = !o;
    if (!o) return;
    const details = detailsText(o);
    ui.hover.textContent = details ? `${titleText(o)} · ${details}` : titleText(o);
  }

  function pickObject(o, latlng) {
    // A selected task still waiting for its point takes the click as its place, even on top of an object.
    const tk = task(selected);
    if (tk && !hasPoint(tk)) { apply(E.updateTask(quest, tk.id, {place: {lat: E.round(latlng.lat), lon: E.round(latlng.lng)}}), {props: true}); return; }
    picked = {o, latlng};
    objects.select(o.key);
    renderProps();
  }

  function objectCard({o, latlng}) {
    const size = sizeText(o);
    const rel = key => world?.relations.get(key);
    const relLabel = key => {
      const r = rel(key);
      if (!r) return key;
      const label = typeText({type: 'relation', tags: r.tags});
      return r.tags.name ? `${r.tags.name} — ${label}` : r.tags.ref ? `${label} ${r.tags.ref}` : label;
    };
    const tags = Object.entries(o.tags).sort(([a], [b]) => a.localeCompare(b));
    return [
      h('p', {class: 'ed-obj-kicker'}, t('ed.obj.title')),
      h('h2', {}, o.tags.name || typeText(o)),
      h('p', {class: 'ed-obj-type'}, [o.tags.name ? typeText(o) : null, detailsText(o) || null].filter(Boolean).join(' · ') || null),
      size ? h('p', {}, t(`ed.obj.size.${size.unit}`, size.value.toLocaleString('ru-RU'))) : null,
      o.members ? h('p', {}, t('ed.obj.members', o.members.length)) : null,
      o.memberOf.length ? h('div', {class: 'ed-obj-rel'}, h('span', {}, t('ed.obj.member-of')),
        h('ul', {}, o.memberOf.map(key => h('li', {}, world?.byKey.has(key)
          ? h('button', {type: 'button', class: 'linklike', onclick: () => pickObject(world.byKey.get(key), latlng)}, relLabel(key))
          : relLabel(key))))) : null,
      h('details', {class: 'ed-obj-tags', open: true},
        h('summary', {}, t('ed.obj.tags', tags.length)),
        tags.length ? h('dl', {}, tags.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : h('p', {}, t('ed.obj.no-tags'))),
      o.source === 'ofm' ? h('p', {class: 'ed-obj-id'}, t('ed.obj.ofm')) : null,
      // the OSM number — of Broker's object, or of a tile object (D-071: the same key, so the two meet)
      (o.source === 'ofm' ? o.osm : o.key) ? h('p', {class: 'ed-obj-id'}, t('ed.obj.id'), ' ', h('code', {}, o.source === 'ofm' ? o.osm : o.key), ' · ',
        h('a', {href: `https://www.openstreetmap.org/${o.source === 'ofm' ? o.osm : `${o.type}/${o.id}`}`, target: '_blank', rel: 'noopener'}, t('ed.obj.open-osm'))) : null,
      h('div', {class: 'actions'}, ...objectActions(o, latlng)),
    ].filter(Boolean);
  }

  // «По контуру» (Э2 in the studio): a task from an object counts by its form; points of the map stay circles.
  function objectActions(o, latlng) {
    const contour = contourPlace(o, latlng);
    const point = {lat: E.round(latlng.lat), lon: E.round(latlng.lng)};
    const done = () => { picked = null; objects.select(null); };
    const tk = task(selected);
    const n = tk ? E.tasksOf(quest).indexOf(tk) + 1 : 0;
    return [
      // Free Play: the same choice as a click on the map — zone, character, item, a task of an activity
      h('button', {type: 'button', class: 'button primary', onclick: () => { done(); renderProps(); placeMenu(latlng, contour); }},
        t(contour ? 'ed.obj.add-contour' : 'ed.obj.add-here')),
      contour && tk && hasPoint(tk) ? h('button', {type: 'button', class: 'button', onclick: () => {
        done();
        apply(E.updateTask(quest, tk.id, {place: contour}), {props: true});
      }}, t('ed.obj.task-n-contour', n)) : null,
      contour && String(selected).startsWith('zone:') ? h('button', {type: 'button', class: 'button', onclick: () => {
        const zid = selected.slice(5); done(); const z = (quest.zones || []).find(x => x.id === zid);
        if (z) updateZone(zid, {place: {...z.place, ...contour}});
      }}, t('ed.obj.zone-n-contour')) : null,
      // a point object (a bench, a tree): the selected zone / character / task moves onto it as a circle
      !contour && formOwner() ? h('button', {type: 'button', class: 'button', onclick: () => { const ow = formOwner(); done(); ow.set(placeAtPoint(ow.place, point)); }},
        t('ed.obj.owner-point', formOwner().title)) : null,
      contour ? null : h('small', {}, t('ed.obj.no-contour')),
      h('button', {type: 'button', class: 'button', onclick: () => { done(); renderProps(); }}, t('ed.obj.close')),
    ].filter(Boolean);
  }

  // --- center bottom: validation ---------------------------------------------------------------------------------
  function renderIssues() {
    if (report) { // the last «▶ Играть»: until the next edit
      renderReport(ui.issues, report, {onCopy: copyReport, onPlayAnyway: () => goPlay(), onStep: id => select(id)});
      return;
    }
    const r = validateQuest(quest);
    const errors = r.issues.filter(i => i.level === 'error');
    const warnings = r.issues.filter(i => i.level === 'warning');
    ui.issues.textContent = '';
    ui.issues.dataset.ok = String(r.ok);
    ui.issues.append(h('p', {class: 'ed-issues-head'}, r.ok
      ? (warnings.length ? t('ed.check.ok-warn', warnings.length) : t('ed.check.ok'))
      : t('ed.check.errors', errors.length, warnings.length)));
    if (r.issues.length) {
      const order = E.tasksOf(quest).map(n => n.id);
      ui.issues.append(h('ul', {}, r.issues.slice(0, 12).map(issue => {
        const fin = quest.nodes.find(n => n.id === issue.node && n.type === 'finish');
        const where = issue.node && order.includes(issue.node) ? t('ed.task-n', order.indexOf(issue.node) + 1)
          : fin ? t('ed.finish') : '';
        const go = fin?.activity ? `end:${fin.activity}` : issue.node;
        return h('li', {class: `lvl-${issue.level}`},
          issue.node ? h('button', {type: 'button', class: 'linklike', onclick: () => select(go)}, where) : null,
          ` ${issueText(issue)}`);
      })));
    }
  }

  // --- right: properties -----------------------------------------------------------------------------------------
  function field(label, control, hint) {
    return h('label', {class: 'ed-field'}, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
  }

  function choice(name, options, current, onPick) {
    return h('div', {class: 'ed-choice', role: 'radiogroup', 'aria-label': name},
      options.map(([value, label]) => h('button', {type: 'button', role: 'radio', 'aria-checked': String(value === current),
        class: value === current ? 'is-on' : '', onclick: () => onPick(value)}, label)));
  }

  function renderProps() {
    renderPropsInner();
    decorateHelp(ui.props); // «?» with a short tip and a link to the «Справочник» (public/help.js)
  }
  function renderPropsInner() {
    ui.props.textContent = '';
    if (picked) { ui.props.append(...objectCard(picked)); return; }
    const key = String(selected ?? '');
    if (key.startsWith('end:')) {
      const act = key.slice(4), fin = E.finishOf(quest, act);
      if (fin) { ui.props.append(...finishPanel(act, fin)); return; }
      selected = null;
    }
    if (key.startsWith('act:')) {
      const a = E.activitiesOf(quest).find(x => x.id === key.slice(4));
      if (a) { ui.props.append(...activityPanel(a)); return; }
      selected = null;
    }
    if (selected === 'settings') { ui.props.append(...settingsPanel()); return; }
    if (selected === 'area') { ui.props.append(...areaPanel()); return; }
    if (selected === 'vars') { ui.props.append(...varsPanel()); return; }
    if (selected === 'hud') { ui.props.append(...hudPanel()); return; }
    if (selected === 'minis') { ui.props.append(...minisPanel()); return; }
    if (String(selected).startsWith('item:')) { ui.props.append(...itemPanel(selected.slice(5))); return; }
    if (String(selected).startsWith('zone:')) { ui.props.append(...zonePanel(selected.slice(5))); return; }
    if (String(selected).startsWith('char:')) { ui.props.append(...charPanel(selected.slice(5))); return; }
    const tk = task(selected);
    if (!tk) { ui.props.append(h('p', {class: 'ed-empty'}, t('ed.select'))); return; }
    const n = E.tasksOf(quest).indexOf(tk) + 1;
    const up = patch => apply(E.updateTask(quest, tk.id, patch));
    const upProps = patch => apply(E.updateTask(quest, tk.id, patch), {props: true});
    const p = tk.place || {};
    const custom = !RADIUS_PRESETS.includes(p.radiusM);
    // «Место» of a task (D-042): none (the objective is not a place), its own on the map, or a reference to a zone —
    // the zone is the one source of its borders (Skyrim's quest aliases, an Unreal objective on a trigger volume)
    const zones = quest.zones || [];
    const placeMode = !tk.place ? 'none' : tk.place.kind === 'zone' ? 'zone' : 'own';
    const own = placeMode === 'own';
    const setPlace = place => apply(E.setTaskPlace(quest, tk.id, place), {props: true});
    const ownAt = () => {
      const z = placeMode === 'zone' ? zones.find(x => x.id === p.zone)?.place : null;
      const c = z ? {lat: z.lat, lon: z.lon} : map ? map.getCenter() : null;
      return c ? {kind: 'circle', lat: c.lat, lon: c.lng ?? c.lon, radiusM: DEFAULTS.radiusM, playerRadiusM: DEFAULTS.playerRadiusM, exitBufferPct: DEFAULTS.exitBufferPct} : null;
    };
    const placeSection = h('div', {class: 'ed-field', 'data-help': 'task-place'}, h('span', {}, t('ed.place.mode')),
      choice(t('ed.place.mode'), ['none', 'own', 'zone'].map(m => [m, t(`ed.place.mode.${m}`)]), placeMode, v => {
        if (v === placeMode) return;
        if (v === 'none') setPlace(null);
        else if (v === 'own') { const at = ownAt(); if (at) setPlace(at); }
        else if (zones.length) setPlace({kind: 'zone', zone: zones[0].id});
      }),
      placeMode === 'zone' ? h('div', {class: 'ed-place-ref'},
        h('select', {'aria-label': t('ed.place.mode.zone'), onchange: e => setPlace({kind: 'zone', zone: e.target.value})},
          zones.map(z => h('option', {value: z.id, selected: z.id === p.zone}, `${z.title || z.id} (${z.id})`)),
          zones.some(z => z.id === p.zone) ? null : h('option', {value: '', selected: true, disabled: true}, t('ed.place.zone-gone', p.zone || '?'))),
        zones.some(z => z.id === p.zone) ? h('button', {type: 'button', class: 'button', onclick: () => { selected = `zone:${p.zone}`; renderMap(); renderProps(); }}, t('ed.place.open-zone')) : null) : null,
      h('small', {}, t(placeMode === 'zone' ? 'ed.place.zone-hint' : placeMode === 'none' ? 'ed.place.none-hint' : 'ed.place.own-hint')),
      placeMode !== 'zone' && !zones.length ? h('small', {}, t('ed.place.no-zones')) : null);

    const heading = title => `${t('ed.task-n', n)} · ${title || t('ed.untitled')}`;
    const head = h('h2', {}, heading(tk.title));
    // append() would print a skipped (null) part as the text "null", hence the filter.
    ui.props.append(...[
      head,
      field(t('ed.f.title'), h('input', {value: tk.title, maxlength: String(LIMITS.title), oninput: e => {
        up({title: e.target.value});
        head.textContent = heading(e.target.value);
      }})),
      field(t('ed.f.text'), h('textarea', {rows: 4, maxlength: String(LIMITS.text), value: tk.text, oninput: e => up({text: e.target.value})})),
      placeSection,
      own && byContour(p) ? h('div', {class: 'ed-field ed-contour'}, h('span', {}, t('ed.f.zone')),
        h('p', {}, t(p.shape.type === 'area' ? 'ed.f.zone-area' : 'ed.f.zone-line', p.osm || '')),
        h('button', {type: 'button', class: 'button', onclick: () => upProps({place: circlePlace(p)})}, t('ed.f.zone-to-circle')),
        h('small', {}, t('ed.f.zone-hint'))) : null,
      !own || byContour(p) ? null : h('div', {class: 'ed-field'}, h('span', {}, t('ed.f.radius')),
        choice(t('ed.f.radius'), [...RADIUS_PRESETS.map(r => [r, `${r} ${t('unit.m')}`]), ['custom', t('ed.f.custom')]],
          custom ? 'custom' : p.radiusM,
          v => upProps({place: {radiusM: v === 'custom' ? (custom ? p.radiusM : 20) : v}})),
        custom ? h('input', {type: 'number', min: String(LIMITS.radiusMin), max: String(LIMITS.radiusMax), step: '1', value: String(p.radiusM),
          'aria-label': t('ed.f.radius-m'), onchange: e => upProps({place: {radiusM: Number(e.target.value)}})}) : null),
      tk.place ? h('div', {class: 'ed-field'}, h('span', {}, t('ed.f.show')),
        choice(t('ed.f.show'), ['text', 'map-point', 'distance'].map(m => [m, t(`show.long.${m}`)]), tk.show?.mode,
          v => upProps({show: {mode: v}}))) : null,
      checksSection(tk),
      pointsSection(tk, upProps),
      // Free Play (owner 2026-12-06): no «Простой / Расширенный» — the rare place fields fold here, remembered
      own && h('details', {class: 'ed-adv', open: localStorage.getItem('qg.placeDetails') === 'open',
        ontoggle: e => { try { localStorage.setItem('qg.placeDetails', e.target.open ? 'open' : ''); } catch {} }},
        h('summary', {}, t('ed.place-details')),
        coordField(tk, upProps),
        field(t('ed.f.player-radius'), h('input', {type: 'number', min: '0', max: String(LIMITS.playerRadiusMax), value: String(p.playerRadiusM),
          onchange: e => upProps({place: {playerRadiusM: Number(e.target.value)}})}), t('ed.f.player-radius-hint')),
        field(t('ed.f.exit'), h('input', {type: 'number', min: '0', max: String(LIMITS.exitBufferMax), value: String(p.exitBufferPct),
          onchange: e => upProps({place: {exitBufferPct: Number(e.target.value)}})}), t('ed.f.exit-hint')),
        // the same «Править форму на карте» as every object of the world (owner 2026-12-06)
        geoman && hasPoint(tk) && (!byContour(p) || (p.shape.type === 'area' && p.shape.rings.length === 1))
          ? h('button', {type: 'button', class: `button${editing === tk.id ? ' primary' : ''}`, onclick: () => { editing = editing === tk.id ? null : tk.id; renderMap(); renderProps(); }},
            t(editing === tk.id ? 'ed.zone.edit-done' : 'ed.zone.edit')) : null,
        h('small', {}, t('ed.place.how'))),
      E.activitiesOf(quest).length > 1 ? h('div', {class: 'ed-field', 'data-help': 'task-activity'}, h('span', {}, t('ed.act')),
        h('select', {onchange: e => { lastAct = e.target.value; apply(E.moveTaskTo(quest, tk.id, e.target.value), {props: true}); }},
          E.activitiesOf(quest).map(a => h('option', {value: a.id, selected: a.id === tk.activity}, a.title || a.id)))) : null,
      h('p', {class: 'ed-next'}, t('ed.next'), ' ', h('b', {}, nextLabel(tk))),
      h('button', {type: 'button', class: 'button danger', onclick: () => {
        if (!confirm(t('ed.delete-confirm', tk.title || t('ed.task-n', n)))) return;
        selected = null;
        apply(E.removeTask(quest, tk.id), {props: true});
      }}, t('ed.delete'))].filter(Boolean));
  }

  // --- Free Play stage 2: an activity and the finish of its line -------------------------------------------------
  function activityPanel(a) {
    const up = patch => apply(E.updateActivity(quest, a.id, patch), {props: true});
    return [h('h2', {}, t('ed.act')),
      h('p', {class: 'ed-note'}, t('ed.act.note')),
      field(t('ed.act.title'), h('input', {value: a.title || '', maxlength: String(LIMITS.title),
        oninput: e => apply(E.updateActivity(quest, a.id, {title: e.target.value}))})),
      h('div', {class: 'ed-field', 'data-help': 'act-launch'}, h('span', {}, t('ed.act.launch')),
        choice(t('ed.act.launch'), ['auto', 'block'].map(k => [k, t(`ed.act.launch.${k}`)]), a.launch || 'auto', v => up({launch: v})),
        h('small', {}, t(`ed.act.launch-hint.${a.launch || 'auto'}`))),
      h('div', {class: 'ed-field', 'data-help': 'act-scoring'}, h('span', {}, t('ed.scoring')),
        choice(t('ed.scoring'), ['none', 'fixed'].map(k => [k, t(`ed.scoring.long.${k}`)]), a.scoring || 'none', v => up({scoring: v === 'none' ? undefined : v})),
        h('small', {}, t('ed.act.scoring-hint'))),
      propsEditor(a.props, next => up({props: Object.keys(next).length ? next : undefined}), t('ed.obj.props-hint')),
      field(t('ed.act.limit'), h('input', {type: 'number', min: '0', max: String(LIMITS.timerSeconds / 60), step: '1',
        value: a.timeLimit ? String(Math.round(a.timeLimit / 6) / 10) : '',
        onchange: e => { const m = Number(e.target.value); up({timeLimit: m > 0 ? Math.min(LIMITS.timerSeconds, Math.max(1, Math.round(m * 60))) : undefined}); }}),
      t('ed.act.limit-hint')),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(a.repeat), onchange: e => up({repeat: e.target.checked || undefined})}),
        ' ', t('ed.act.repeat')),
      h('small', {}, t('ed.act.repeat-hint')),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(a.main), onchange: e => up({main: e.target.checked || undefined})}),
        ' ', t('ed.act.main')),
      h('small', {}, t('ed.act.main-hint')),
      // the card in the player's quest log (D-043)
      h('h3', {}, t('ed.act.card')),
      h('div', {class: 'ed-field', 'data-help': 'act-customer'}, h('span', {}, t('ed.act.customer')),
        h('select', {onchange: e => up({customer: e.target.value || undefined})},
          h('option', {value: '', selected: !a.customer}, t('ed.act.customer-none')),
          (quest.characters || []).map(c => h('option', {value: c.id, selected: c.id === a.customer}, c.title || c.id))),
        h('small', {}, t('ed.act.customer-hint'))),
      field(t('ed.act.reward'), h('input', {value: a.reward || '', maxlength: String(LIMITS.title), placeholder: t('ed.act.reward-ph'),
        oninput: e => apply(E.updateActivity(quest, a.id, {reward: e.target.value || undefined}))}), t('ed.act.reward-hint')),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(a.abandon), onchange: e => up({abandon: e.target.checked || undefined})}),
        ' ', t('ed.act.abandon')),
      h('small', {}, t('ed.act.abandon-hint')),
      a.abandon ? field(t('ed.act.abandon-text'), h('input', {value: a.abandonText || '', maxlength: String(LIMITS.button * 4), placeholder: t('ed.act.abandon-ph'),
        oninput: e => apply(E.updateActivity(quest, a.id, {abandonText: e.target.value || undefined}))}), t('ed.act.abandon-text-hint')) : null,
      h('p', {class: 'ed-note'}, t('ed.act.id', a.id)),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => {
        if (!confirm(t('ed.act.delete-confirm', a.title || a.id, E.tasksOf(quest, a.id).length))) return;
        selected = null;
        apply(E.removeActivity(quest, a.id), {props: true});
      }}, t('ed.act.delete')))];
  }
  function finishPanel(act, fin) {
    const up = patch => apply(E.updateFinish(quest, act, patch), {props: true});
    const a = E.activitiesOf(quest).find(x => x.id === act);
    return [h('h2', {}, `${t('ed.finish')} · ${a?.title || act}`),
      h('div', {class: 'ed-field', 'data-help': 'finish-result'}, h('span', {}, t('ed.finish.result')),
        choice(t('ed.finish.result'), ['done', 'failed'].map(k => [k, t(`ed.finish.result.${k}`)]), fin.result || 'done',
          v => up({result: v === 'done' ? undefined : v}))),
      field(t('ed.finish-text'), h('textarea', {rows: 4, maxlength: String(LIMITS.text), value: fin.text,
        oninput: e => apply(E.setFinishText(quest, act, e.target.value))})),
      h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: Boolean(fin.ends), onchange: e => up({ends: e.target.checked || undefined})}),
        ' ', t('ed.finish.ends')),
      h('small', {}, t('ed.finish.ends-hint')),
      h('div', {class: 'ed-field ed-danger'}, h('button', {type: 'button', class: 'button danger', onclick: () => { selected = null; apply(E.removeFinish(quest, act), {props: true}); }}, t('ed.finish.remove')))];
  }

  // --- Э1б bricks: checks, points, hints, quest settings ----------------------------------------------------------
  function checksSection(tk) {
    const list = tk.checks?.list || [];
    const set = (kind, patch, props = false) => apply(E.setCheck(quest, tk.id, kind, patch), {props});
    const rows = list.map(c => {
      const remove = h('button', {type: 'button', class: 'ed-x', title: t('ed.check.remove'), 'aria-label': t('ed.check.remove'),
        onclick: () => set(c.kind, null, true)}, '×');
      let body;
      if (c.kind === 'gps') {
        body = field(t('ed.f.button'), h('input', {value: c.confirm || '', maxlength: String(LIMITS.button),
          oninput: e => set('gps', {confirm: e.target.value})}), t('ed.f.button-hint'));
      } else if (c.kind === 'code' || c.kind === 'qr') {
        body = field(t(`ed.check.${c.kind}.value`), h('input', {value: c.value || '', maxlength: String(LIMITS.answer),
          oninput: e => set(c.kind, {value: e.target.value})}), t(`ed.check.${c.kind}.hint`));
      } else if (c.kind === 'answer') {
        body = h('div', {class: 'ed-sub'},
          field(t('ed.check.answer.values'), h('input', {value: (c.values || []).join(', '), maxlength: '1000',
            onchange: e => set('answer', {values: e.target.value.split(',').map(v => v.trim()).filter(Boolean)}, true)}), t('ed.check.answer.hint')),
          field(t('ed.check.answer.attempts'), h('input', {type: 'number', min: '1', max: String(LIMITS.attempts), value: String(c.attempts ?? 3),
            onchange: e => set('answer', {attempts: Math.max(1, Math.round(Number(e.target.value) || 1))}, true)})));
      } else if (c.kind === 'script') {
        body = h('small', {}, t('ed.check.script.hint'));
      } else body = h('p', {}, c.kind);
      return h('div', {class: 'ed-brick'}, h('div', {class: 'ed-brick-head'}, h('b', {}, t(`ed.check.${c.kind}.title`)), remove), body);
    });
    const missing = ['gps', 'code', 'qr', 'answer', 'script'].filter(k => !list.some(c => c.kind === k));
    const need = tk.checks?.need ?? 'all';
    return h('fieldset', {class: 'ed-group'}, h('legend', {}, t('ed.checks')),
      rows.length ? rows : h('p', {class: 'ed-warn'}, t('issue.checks.none')),
      list.length > 1 ? h('div', {class: 'ed-field'}, h('span', {}, t('ed.check.need')),
        choice(t('ed.check.need'), [['all', t('ed.check.need.all')], ['any', t('ed.check.need.any')],
          ...Array.from({length: Math.max(0, list.length - 2)}, (_, i) => [i + 2, t('ed.check.need.n', i + 2, list.length)])], need,
        v => apply(E.updateTask(quest, tk.id, {checks: {need: v}}), {props: true}))) : null,
      missing.length ? h('div', {class: 'ed-add-row'}, missing.map(k => h('button', {type: 'button', class: 'button',
        onclick: () => set(k, k === 'qr' ? {value: E.newQrValue()} : {}, true)}, t(`ed.check.add.${k}`)))) : null);
  }

  // Free Play (owner 2026-12-06): «Баллы» is chosen per activity
  const scoringOf = tk => (E.activitiesOf(quest).find(a => a.id === tk?.activity)?.scoring) || 'none';
  function pointsSection(tk, upProps) {
    const scoring = scoringOf(tk);
    if (scoring === 'none') return h('p', {class: 'ed-note'}, t('ed.points.off'));
    const pt = tk.points || {};
    return h('fieldset', {class: 'ed-group'}, h('legend', {}, t('ed.points')),
      field(t('ed.points.base'), h('input', {type: 'number', step: '1', value: pt.base === undefined ? '' : String(pt.base),
        onchange: e => { const v = e.target.value.trim(); upProps({points: v === '' ? undefined : {base: Number(v)}}); }})));
  }

  // --- K3.3: areas of Broker — the organizer's own names, a new order (draw or the visible map → estimate → order),
  // the orders of this quest with their status. Owner decisions 2026-11-30; contract dev-hub/contracts/gamegis-tiles.md.
  let draft = null; // {bbox, estimate?, error?, busy?, base: 'new'|'replaces:<id>'|'extends:<id>', alias, freeze, sent?}
  let drawingArea = false;
  const setSettingsKey = (key, value) => apply(E.setSettings(quest, {[key]: value}), {props: true});
  async function estimateDraft(bbox) {
    draft = {bbox, base: 'new', alias: draft?.alias || '', freeze: draft?.freeze || '', busy: true};
    renderProps(); renderMap();
    try { draft.estimate = await areaSource.estimate(bbox); }
    catch (error) { record('area.estimate', errorData(error)); draft.error = error?.message || 'network'; }
    draft.busy = false;
    renderProps(); renderMap();
  }
  async function sendOrder() {
    const e = draft.estimate;
    const [how, id] = draft.base.split(':');
    draft.busy = true; renderProps();
    let r;
    try { r = await areaSource.order({bbox: e.bbox, freezeUntil: draft.freeze || undefined, ...(how === 'replaces' ? {replaces: id} : how === 'extends' ? {extends: id} : {})}); }
    catch (error) { r = {sent: false, reason: error?.message || 'NETWORK_ERROR'}; }
    draft.busy = false;
    if (!r.sent) { draft.error = r.reason; renderProps(); return; }
    const st = quest.settings || {};
    const entry = {orderId: r.orderId, status: r.status || 'ACCEPTED', bbox: e.bbox, areaKm2: e.areaKm2, at: new Date().toISOString(),
      ...(draft.alias.trim() ? {alias: draft.alias.trim().slice(0, ORDER_LIMITS.alias)} : {}), ...(draft.freeze ? {freezeUntil: draft.freeze} : {}),
      ...(how !== 'new' ? {[how]: id} : {})};
    draft = null;
    setSettingsKey('areaOrders', withOrder(st.areaOrders, entry));
    renderMap();
  }
  async function checkOrder(o, manual = false) {
    let r;
    try { r = await areaSource.orderStatus(o.orderId); } catch (error) { record('area.status', errorData(error)); return; }
    const st = quest.settings || {};
    const was = (st.areaOrders || []).find(x => x.orderId === o.orderId);
    if (was && was.status === r.status && (was.areaId || null) === (r.areaId || null)) { // nothing new: no save
      if (manual) notify(t('ed.area.news.same', t(`ed.area.status.${r.status}`)));
      return;
    }
    if (r.status !== was?.status && ['READY', 'NEEDS_OWNER', 'REJECTED'].includes(r.status)) notify(t(`ed.area.news.${r.status}`, o.alias || r.areaId || o.orderId));
    let next = E.setSettings(quest, {areaOrders: withOrder(st.areaOrders, {orderId: o.orderId, status: r.status, reason: r.reason || [], areaId: r.areaId || null})});
    if (r.status === 'READY' && r.areaId && o.alias && !(st.areaAliases || {})[r.areaId]) {
      next = E.setSettings(next, {areaAliases: {...(st.areaAliases || {}), [r.areaId]: o.alias}});
    }
    if (r.status === 'READY' && r.areaId) next = withArea(next, r.areaId); // a ready order is this quest's area
    apply(next, {props: true});
    if (r.status === 'READY' && !areas.some(a => a.id === r.areaId)) loadAreas();
  }
  // Open orders are checked by themselves every minute while the studio is open (the organizer asked 2026-11-30).
  let orderTimer = null;
  function watchOrders() {
    clearInterval(orderTimer);
    orderTimer = setInterval(() => {
      if (!root.isConnected || !quest) { clearInterval(orderTimer); return; }
      for (const o of (quest.settings?.areaOrders || []).filter(x => !ORDER_DONE.includes(x.status))) checkOrder(o);
    }, 60000);
  }
  function notify(text) {
    ui.toast?.remove();
    ui.toast = h('div', {class: 'ed-toast', role: 'status'}, text, h('button', {type: 'button', class: 'linklike', onclick: () => ui.toast.remove()}, '×'));
    root.append(ui.toast);
    setTimeout(() => ui.toast?.remove(), 15000);
  }

  function areaPanel() {
    const st = quest.settings || {};
    const aliases = st.areaAliases || {};
    const orders = st.areaOrders || [];
    const out = [h('h2', {}, t('ed.area')), h('p', {class: 'ed-note'}, t('ed.area.lead'))];
    const ids = connectedIds(quest);
    const hidden = hiddenAreas();
    const size = a => `${String(bboxKm2(a.bbox)).replace('.', ',')} км²`;
    // 1. the areas of this quest: card, show, visibility, own name, disconnect
    out.push(h('div', {class: 'ed-field'}, h('span', {}, t('ed.area.connected', ids.length, AREA_LIMIT)),
      ids.length ? h('ol', {class: 'ed-area-cards'}, ids.map(id => {
        const a = catalog.find(x => x.id === id);
        const info = areaInfo.get(id);
        return h('li', {class: `ed-area-card${hidden.has(id) ? ' is-hidden' : ''}`},
          h('div', {class: 'ed-area-head'}, h('b', {}, aliases[id] || a?.name || id), (aliases[id] || a?.name || id) !== id ? h('small', {}, id) : null),
          h('small', {}, a ? [size(a), info ? t('ed.area.objects', info.count.toLocaleString('ru-RU')) : null,
            info?.dataTimestamp ? t('ed.area.data', String(info.dataTimestamp).slice(0, 10).split('-').reverse().join('.')) : null].filter(Boolean).join(' · ') : t('ed.area.gone')),
          h('input', {value: aliases[id] || '', maxlength: String(ORDER_LIMITS.alias), placeholder: t('ed.area.alias-ph'), 'aria-label': t('ed.area.alias'),
            onchange: e => setSettingsKey('areaAliases', {...aliases, [id]: e.target.value.trim() || undefined})}),
          h('div', {class: 'actions'},
            a ? h('button', {type: 'button', class: 'button', onclick: () => fitArea(a, true)}, t('ed.area.show')) : null,
            a ? h('button', {type: 'button', class: 'button', 'aria-pressed': String(!hidden.has(id)),
              onclick: () => { setHidden(id, !hidden.has(id)); loadAreas(); renderProps(); }}, hidden.has(id) ? t('ed.area.visible-off') : t('ed.area.visible-on')) : null,
            h('button', {type: 'button', class: 'button danger', onclick: () => connectArea(id, false)}, t('ed.area.disconnect'))));
      })) : h('p', {class: 'ed-note'}, t('ed.area.none-connected'))));
    // 2. the Broker catalogue: search by name / id / own name; connect
    const list = h('ol', {class: 'ed-area-cards'});
    const fill = () => {
      list.textContent = '';
      const found = searchAreas(catalog, areaQuery, {aliases, connected: ids}).filter(a => !ids.includes(a.id));
      if (!found.length) list.append(h('li', {class: 'ed-note'}, !catalog.length ? t('ed.area.none') : areaQuery.trim() ? t('ed.area.no-match') : t('ed.area.all-connected')));
      for (const a of found.slice(0, 50)) list.append(h('li', {class: 'ed-area-card'},
        h('div', {class: 'ed-area-head'}, h('b', {}, aliases[a.id] || a.name || a.id), (aliases[a.id] || a.name || a.id) !== a.id ? h('small', {}, a.id) : null),
        h('small', {}, size(a)),
        h('div', {class: 'actions'},
          h('button', {type: 'button', class: 'button', onclick: () => fitArea(a, true)}, t('ed.area.show')),
          h('button', {type: 'button', class: 'button primary', disabled: ids.length >= AREA_LIMIT, onclick: () => connectArea(a.id)}, t('ed.area.connect')))));
    };
    fill();
    out.push(h('div', {class: 'ed-field'}, h('span', {}, t('ed.area.catalog', catalog.length)),
      h('input', {type: 'search', value: areaQuery, placeholder: t('ed.area.search'), 'aria-label': t('ed.area.search'),
        oninput: e => { areaQuery = e.target.value; fill(); }}),
      list));
    // a new order
    const box = [h('span', {}, t('ed.area.new'))];
    box.push(h('div', {class: 'actions'},
      geoman ? h('button', {type: 'button', class: 'button', onclick: () => { drawingArea = true; map.pm.enableDraw('Rectangle'); }}, t('ed.area.draw')) : null,
      h('button', {type: 'button', class: 'button', onclick: () => { const b = bboxOf(map?.getBounds()); if (b) estimateDraft(b); }}, t('ed.area.view'))));
    if (draft?.busy) box.push(h('p', {}, t('ed.area.busy')));
    if (draft?.error) box.push(h('p', {class: 'ph-wrong'}, t('ed.area.error', draft.error)));
    const e = draft?.estimate;
    if (e && !draft.busy) {
      const v = verdictOf(e);
      box.push(h('p', {}, t('ed.area.estimate', String(e.areaKm2).replace('.', ','), bytesText(e.estimatedBytes))),
        h('small', {}, t('ed.area.real-box')),
        h('p', {class: v.kind === 'rejected' ? 'ph-wrong' : ''}, t(`ed.area.verdict.${v.kind}`, v.codes.map(c => t(`ed.area.code.${c}`)).join('; '))));
      if (e.overlaps.length) {
        box.push(h('small', {}, t('ed.area.overlaps')),
          choice(t('ed.area.base'), [['new', t('ed.area.base.new')], ...e.overlaps.flatMap(o => [[`replaces:${o.id}`, t('ed.area.base.replaces', o.id, o.frozen ? t('ed.area.frozen') : '')],
            [`extends:${o.id}`, t('ed.area.base.extends', o.id, o.frozen ? t('ed.area.frozen') : '')]])], draft.base, x => { draft.base = x; renderProps(); }));
      }
      const freezeBad = !freezeOk(draft.freeze);
      box.push(field(t('ed.area.alias'), h('input', {value: draft.alias, maxlength: String(ORDER_LIMITS.alias), placeholder: t('ed.area.alias-ph'),
        oninput: ev => { draft.alias = ev.target.value; }})),
      field(t('ed.area.freeze'), h('input', {type: 'date', value: draft.freeze, onchange: ev => { draft.freeze = ev.target.value; renderProps(); }}),
        freezeBad ? t('ed.area.freeze-bad') : t('ed.area.freeze-hint')),
      h('div', {class: 'actions'},
        h('button', {type: 'button', class: 'button primary', disabled: v.kind === 'rejected' || freezeBad, onclick: () => sendOrder()}, t('ed.area.order')),
        h('button', {type: 'button', class: 'button', onclick: () => { draft = null; renderProps(); renderMap(); }}, t('ed.area.cancel'))));
    }
    out.push(h('div', {class: 'ed-field'}, ...box));
    // orders of this quest
    if (orders.length) {
      out.push(h('div', {class: 'ed-field'}, h('span', {}, t('ed.area.orders')),
        h('ol', {class: 'ed-vars ed-area-rows'}, orders.map(o => h('li', {},
          h('span', {}, `${o.alias || o.orderId} · ${String(o.areaKm2 ?? '?').replace('.', ',')} км² · `, h('b', {}, t(`ed.area.status.${o.status}`) || o.status),
            o.areaId ? ` → ${o.areaId}` : '', o.freezeUntil ? ` · ${t('ed.area.frozen-until', o.freezeUntil.split('-').reverse().join('.'))}` : '',
            (o.reason || []).length ? ` · ${o.reason.map(c => t(`ed.area.code.${c}`)).join('; ')}` : ''),
          ORDER_DONE.includes(o.status) ? null : h('button', {type: 'button', class: 'button', onclick: () => checkOrder(o, true)}, t('ed.area.check'))))),
        h('small', {}, t('ed.area.orders-hint'))));
    }
    return out;
  }

  function settingsPanel() {
    const st = quest.settings || {};
    const set = (patch, props = true) => apply(E.setSettings(quest, patch), {props});
    return [
      h('h2', {}, t('ed.settings')),
      // D-103: what the player's phone is in the world of the quest («ПДА · Сеть Зоны»)
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.device')),
        h('input', {value: deviceOf(quest), maxlength: String(DEVICE_MAX), placeholder: t('ed.device.placeholder'), 'aria-label': t('ed.device'),
          onchange: e => { const v = e.target.value.replace(/\s+/g, ' ').trim().slice(0, DEVICE_MAX); set({device: v || undefined}); }}),
        h('small', {}, t('ed.device.hint'))),
      // D-101: the look of the player's screen
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.skin')),
        choice(t('ed.skin'), SKINS.map(k => [k, t(`ed.skin.${k}`)]), SKINS.includes(st.skin) ? st.skin : 'base', v => set({skin: v === 'base' ? undefined : v})),
        h('small', {}, t('ed.skin.hint'))),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.check-mode')),
        choice(t('ed.check-mode'), ['off', 'button', 'auto'].map(k => [k, t(`ed.check-mode.${k}`)]), st.check || 'button', v => set({check: v})),
        h('small', {}, t('ed.check-mode.hint'))),
      // D-053: the random stream per player (old quests) or per playthrough (new quests; may be switched on here)
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.random')),
        choice(t('ed.random'), ['run', 'player'].map(k => [k, t(`ed.random.${k}`)]), st.random || 'player', v => set({random: v})),
        h('small', {}, t('ed.random.hint'))),
      // D-063: the player's map — which pictures the player may pick, the default, whether his trail is allowed
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.basemaps')),
        h('div', {class: 'ed-checks'}, BASEMAPS.map(id => {
          const allowed = st.basemaps || BASEMAPS;
          return h('label', {class: 'ed-check'}, h('input', {type: 'checkbox', checked: allowed.includes(id), onchange: e => {
            const next = BASEMAPS.filter(b => (b === id ? e.target.checked : allowed.includes(b)));
            if (!next.length) { e.target.checked = true; return; }
            set({basemaps: next.length === BASEMAPS.length ? undefined : next, basemap: next.includes(st.basemap) ? st.basemap : undefined});
          }}), ' ', t(`pmap.base.${id}`));
        })),
        choice(t('ed.basemap'), (st.basemaps || BASEMAPS).map(id => [id, t(`pmap.base.${id}`)]), allowedBasemaps(quest).def, v => set({basemap: v})),
        h('small', {}, t('ed.basemaps.hint'))),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.trail')),
        choice(t('ed.trail'), [['on', t('ed.trail.on')], ['off', t('ed.trail.off')]], st.trail === false ? 'off' : 'on', v => set({trail: v === 'off' ? false : undefined})),
        h('small', {}, t('ed.trail.hint'))),
      // D-070: «Начать заново» on the player's phone — on for tests, off for competitions (no replaying for a better score)
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.restart')),
        choice(t('ed.restart'), [['on', t('ed.restart.on')], ['off', t('ed.restart.off')]], st.restart === false ? 'off' : 'on', v => set({restart: v === 'off' ? false : undefined})),
        h('small', {}, t('ed.restart.hint'))),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.fog')),
        choice(t('ed.fog'), ['off', 'on'].map(k => [k, t(`ed.fog.${k}`)]), st.fog || 'off', v => set({fog: v})),
        h('small', {}, t('ed.fog.hint'))),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.lab-start')),
        st.labStart ? h('div', {class: 'actions'}, h('button', {type: 'button', class: 'button', onclick: () => map?.setView([st.labStart.lat, st.labStart.lon], 17)}, t('ed.lab-start.show')),
          h('button', {type: 'button', class: 'button danger', onclick: () => set({labStart: null})}, t('ed.lab-start.remove'))) : null,
        h('small', {}, st.labStart ? t('ed.lab-start.hint') : t('ed.lab-start.none'))),
      field(t('ed.contact'), h('input', {value: st.contact || '', maxlength: String(LIMITS.contact), placeholder: t('ed.contact.placeholder'),
        oninput: e => set({contact: e.target.value}, false)}), t('ed.contact.hint')),
      h('div', {class: 'ed-field ed-danger'},
        h('button', {type: 'button', class: 'button danger', disabled: !canDelete(quest), title: canDelete(quest) ? '' : t('del.active'),
          onclick: async () => { if (await removeQuest(cloud, quest)) { dirty = false; location.hash = '#organizer'; } }}, t('del.quest')),
        canDelete(quest) ? '' : h('small', {}, t('del.active'))),
    ];
  }

  function coordField(tk, upProps) {
    const value = hasPoint(tk) ? `${tk.place.lat}, ${tk.place.lon}` : '';
    const msg = h('small', {}, t('ed.f.coords-hint'));
    const input = h('input', {value, placeholder: '50.97, 11.02', onchange: e => {
      const pt = E.parseCoordinates(e.target.value);
      if (!pt) { msg.textContent = t('ed.f.coords-bad'); msg.dataset.bad = '1'; return; }
      fitted = false;
      upProps({place: {...pt, kind: 'circle', shape: undefined}});
      if (map) map.setView([pt.lat, pt.lon], Math.max(map.getZoom(), 16));
    }});
    return h('label', {class: 'ed-field'}, h('span', {}, t('ed.f.coords')), input, msg);
  }

  function nextLabel(tk) {
    const all = E.tasksOf(quest);
    const line = all.filter(x => x.activity === tk.activity);
    const i = line.indexOf(tk);
    const next = line[i + 1];
    return next ? `${t('ed.task-n', all.indexOf(next) + 1)} · «${next.title || t('ed.untitled')}»`
      : E.finishOf(quest, tk.activity) ? t('ed.finish') : t('ed.next.end');
  }

  // --- open / close ----------------------------------------------------------------------------------------------
  async function open(id, {tab: startTab = 'map'} = {}) {
    logic?.dispose(); logic = null; report = null; tab = 'map';
    root.textContent = t('ed.loading');
    cloud = await ensureCloud();
    if (!cloud) { location.hash = '#organizer'; return; }
    try {
      quest = await cloud.loadQuest(id);
    } catch (error) {
      record('quest.load', errorData(error));
      root.textContent = t('ed.load-error', error?.code || 'unknown');
      return;
    }
    if (!quest) { root.textContent = t('ed.not-found'); return; }
    const check = validateQuest(quest);
    if (check.issues.some(i => i.code === 'quest.format-version')) { // owner 2026-11-19: old formats are not kept alive
      const id0 = quest.id;
      root.textContent = '';
      root.append(h('div', {class: 'ed-old'}, h('p', {}, issueText(check.issues[0])),
        h('button', {type: 'button', class: 'button danger', onclick: async () => {
          if (!confirm(t('ed.old.delete-confirm', quest.title || id0))) return;
          try { await cloud.deleteQuest(id0); location.hash = '#organizer'; } catch (error) { record('quest.delete', errorData(error)); }
        }}, t('ed.old.delete')),
        h('a', {class: 'button', href: '#organizer'}, t('ed.back'))));
      return;
    }
    quest = toV2(quest); // a quest of the one-line days opens as a world with one activity
    selected = E.tasksOf(quest)[0]?.id ?? null;
    fitted = false; map = null; dirty = false; picked = null; objects = null; texts = null; ui.layerList = null; ui.areaStatus = null; ui.hover = null;
    stack = loadStack(quest.id) || []; drawn = [];
    for (const k of Object.keys(panes)) delete panes[k];
    build();
    renderList(); renderIssues(); renderHint(); renderProps();
    showSave('saved');
    offerBackup();
    syncParty().catch(() => {}); // which version the game plays — on the toolbar button
    await startMap();
    setTab(startTab);
  }

  // Leaving the screen: write what is pending.
  function close() {
    if (dirty) saveNow();
    logic?.dispose(); logic = null;
    map?.remove();
    map = null;
    objects = null; texts = null;
  }

  return {open, close, get quest() { return quest; }, flush: saveNow};
}

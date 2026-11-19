// Quest constructor, G1 step 2.3 — made for a computer: task list | map | properties (owner decision 2026-11-18).
// The screen edits the quest only through public/quest/edit.js and checks it with public/quest/format.js,
// so what is saved is always the engine's own format. The map is Leaflet with OpenStreetMap tiles.
import {t, issueText} from './i18n.js';
import {validateQuest, RADIUS_PRESETS, DEFAULTS, LIMITS} from './quest/format.js';
import * as E from './quest/edit.js';
import {record, errorData} from './diagnostics.js';
import {createObjectLayer, OBJECTS_MIN_ZOOM} from './map/layer.js';
import {createAreaSource} from './map/areas.js';
import {titleText, typeText, detailsText} from './map/labels.js';
import {sizeText} from './map/osm.js';
import {normalizeStack, moveLayer, setLayer, zIndexes, taskLayer, isTaskLayer} from './map/stack.js';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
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
  leafletPromise ??= import(`${LEAFLET}leaflet-src.esm.js`);
  return leafletPromise;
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
  let mode = 'simple';
  let saveTimer = null;
  let saving = Promise.resolve();
  let dirty = false;
  let L = null;
  let map = null;
  let fitted = false;
  let stack = [];           // layer panel, top first (public/map/stack.js)
  let drawn = [];           // task and route shapes currently on the map
  const panes = {};         // layer id → {pane name, svg renderer}
  // Object map (owner decisions 2026-11-19): the organizer sees the truth; every object of the area is clickable.
  let osmTiles = null;
  let objects = null;       // object layer (public/map/layer.js)
  let world = null;         // {byKey, relations, count} of all loaded areas
  let areas = [];           // Broker full-map areas [{id, name, bbox}]
  let areaState = 'idle';   // idle | loading | ready | none | error
  let areaError = '';
  let picked = null;        // {o, latlng}: object whose card is open

  const ui = {};

  function build() {
    root.textContent = '';
    ui.title = h('input', {class: 'ed-title', 'aria-label': t('ed.quest-title'), maxlength: String(LIMITS.title),
      oninput: e => apply(E.setTitle(quest, e.target.value))});
    ui.save = h('span', {class: 'ed-save', role: 'status', 'aria-live': 'polite'});
    ui.modeSimple = h('button', {type: 'button', onclick: () => setMode('simple')}, t('ed.mode.simple'));
    ui.modeAdv = h('button', {type: 'button', onclick: () => setMode('advanced')}, t('ed.mode.advanced'));
    ui.list = h('ol', {class: 'ed-tasks'});
    ui.finish = h('button', {type: 'button', class: 'ed-finish', onclick: () => select('end')});
    ui.hint = h('div', {class: 'ed-hint'});
    ui.mapBox = h('div', {class: 'ed-map', 'aria-label': t('ed.map')});
    ui.issues = h('div', {class: 'ed-issues'});
    ui.props = h('div', {class: 'ed-props'});
    root.append(
      h('header', {class: 'ed-bar'},
        h('a', {class: 'ed-back', href: '#organizer'}, t('ed.back')),
        ui.title,
        h('span', {class: 'ed-status'}, t('status.draft')),
        ui.save,
        h('div', {class: 'ed-mode', role: 'group', 'aria-label': t('ed.mode')}, ui.modeSimple, ui.modeAdv)),
      h('div', {class: 'ed-narrow'}, t('ed.narrow')),
      h('div', {class: 'ed-body'},
        h('nav', {class: 'ed-left', 'aria-label': t('ed.tasks')},
          h('h2', {}, t('ed.tasks')),
          ui.list,
          h('button', {type: 'button', class: 'ed-add', onclick: () => addTask()}, t('ed.add')),
          ui.finish,
          h('p', {class: 'ed-note'}, t('ed.order-note'))),
        h('section', {class: 'ed-center'}, ui.hint, ui.mapBox, ui.issues),
        h('aside', {class: 'ed-right', 'aria-label': t('ed.props')}, ui.props)));
  }

  // --- state changes ---------------------------------------------------------------------------------------------
  function apply(next, {props = false} = {}) {
    quest = next;
    dirty = true;
    renderList(); renderMap(); renderIssues(); renderHint();
    if (props) renderProps();
    scheduleSave();
  }

  function select(id) {
    selected = id;
    if (picked) { picked = null; objects?.select(null); }
    renderList(); renderMap(); renderProps(); renderHint();
  }

  function setMode(next) {
    mode = next;
    ui.modeSimple.setAttribute('aria-pressed', String(mode === 'simple'));
    ui.modeAdv.setAttribute('aria-pressed', String(mode === 'advanced'));
    renderProps();
  }

  function addTask(point) {
    const r = E.addTask(quest, point);
    selected = r.id;
    apply(r.quest, {props: true});
  }

  const task = id => quest.nodes.find(n => n.id === id && n.type === 'task');
  const hasPoint = tk => Number.isFinite(tk?.place?.lat) && Number.isFinite(tk?.place?.lon);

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
      () => { if (!dirty) showSave('saved'); },
      error => { dirty = true; record('quest.save', errorData(error)); showSave('error', error?.code || 'unknown'); });
    return saving;
  }

  function showSave(state, code) {
    ui.save.dataset.state = state;
    ui.save.textContent = state === 'error' ? t('ed.save.error', code) : t(`ed.save.${state}`);
  }

  // --- left: task list -------------------------------------------------------------------------------------------
  function renderList() {
    ui.title.value !== quest.title && (ui.title.value = quest.title);
    const tasks = E.tasksOf(quest);
    ui.list.textContent = '';
    tasks.forEach((tk, i) => {
      const sub = hasPoint(tk)
        ? `${t(`show.${tk.show.mode}`)} · ${tk.place.radiusM} ${t('unit.m')}`
        : t('ed.no-point');
      const row = h('li', {class: `ed-task${tk.id === selected ? ' is-selected' : ''}`},
        h('button', {type: 'button', class: 'ed-task-main', onclick: () => select(tk.id), 'aria-current': tk.id === selected ? 'true' : null},
          h('span', {class: 'ed-num'}, String(i + 1)),
          h('span', {class: 'ed-task-text'}, h('b', {}, tk.title || t('ed.untitled')), h('small', {}, sub))),
        tk.id === selected ? h('span', {class: 'ed-task-move'},
          h('button', {type: 'button', 'aria-label': t('ed.up'), title: t('ed.up'), disabled: i === 0,
            onclick: () => apply(E.moveTask(quest, tk.id, -1), {props: true})}, '↑'),
          h('button', {type: 'button', 'aria-label': t('ed.down'), title: t('ed.down'), disabled: i === tasks.length - 1,
            onclick: () => apply(E.moveTask(quest, tk.id, 1), {props: true})}, '↓')) : null);
      ui.list.append(row);
    });
    ui.finish.className = `ed-finish${selected === 'end' ? ' is-selected' : ''}`;
    ui.finish.textContent = '';
    ui.finish.append(h('b', {}, t('ed.finish')), h('small', {}, E.finishOf(quest).text || ''));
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
    const target = e.originalEvent?.target;
    if (target && (!ui.mapBox.contains(target) || target.closest?.('.leaflet-control'))) return;
    const point = {lat: E.round(e.latlng.lat), lon: E.round(e.latlng.lng)};
    if (picked) { picked = null; objects?.select(null); }
    const tk = task(selected);
    if (tk && !hasPoint(tk)) apply(E.updateTask(quest, tk.id, {place: point}), {props: true});
    else addTask(point);
  }

  // Every layer of the panel has its own Leaflet pane: z-index = place in the panel, opacity, display.
  function paneOf(id) {
    if (!panes[id]) {
      const name = id === 'objects' ? 'qg-objects' : `qg-${id.replace(/[^\w-]/g, '-')}`;
      if (!map.getPane(name)) map.createPane(name);
      panes[id] = {name, renderer: id === 'objects' || id === 'base' ? null : L.svg({pane: name, padding: 0.5})};
    }
    return panes[id];
  }

  function renderMap() {
    if (!map) return;
    syncStack();
    for (const layer of drawn) layer.remove();
    drawn = [];
    const add = layer => { drawn.push(layer.addTo(map)); return layer; };
    const tasks = E.tasksOf(quest);
    const line = [];
    tasks.forEach((tk, i) => {
      if (!hasPoint(tk)) return;
      const {name: pane, renderer} = paneOf(taskLayer(tk.id));
      const at = [tk.place.lat, tk.place.lon];
      line.push(at);
      const isSel = tk.id === selected;
      add(L.circle(at, {pane, renderer, radius: tk.place.radiusM + tk.place.playerRadiusM, color: '#9a6a0e', weight: 1.5, dashArray: '4 6', fill: false, interactive: false}));
      add(L.circle(at, {pane, renderer, radius: tk.place.radiusM, color: '#c98a12', weight: isSel ? 3 : 2, fillColor: '#f2b544', fillOpacity: isSel ? 0.3 : 0.18, interactive: false}));
      const marker = add(L.marker(at, {
        pane, draggable: true, keyboard: true, title: tk.title || t('ed.untitled'), alt: `${i + 1}`,
        icon: L.divIcon({className: '', html: `<span class="ed-pin${isSel ? ' is-selected' : ''}"><b>${i + 1}</b></span>`, iconSize: [34, 34], iconAnchor: [17, 34]}),
      }));
      marker.on('click', () => select(tk.id));
      marker.on('dragend', () => {
        const ll = marker.getLatLng();
        selected = tk.id;
        apply(E.updateTask(quest, tk.id, {place: {lat: E.round(ll.lat), lon: E.round(ll.lng)}}), {props: true});
      });
    });
    if (line.length > 1) {
      const {name: pane, renderer} = paneOf('route');
      add(L.polyline(line, {pane, renderer, color: '#14231c', weight: 2.5, dashArray: '8 8', interactive: false}));
    }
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
    addLayerControl();
    map.on('click', onMapClick);
    map.on('zoomend', () => { renderHint(); renderAreaStatus(); });
    renderMap();
    applyLayers();
    setTimeout(() => map.invalidateSize(), 0);
    loadAreas();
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
      } else if (e.id === 'objects') objects.setVisible(e.visible);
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
    ui.areaStatus.textContent = text;
    ui.areaList.textContent = '';
    if (areas.length) {
      ui.areaList.append(h('span', {}, t('ed.objects.areas')), ...areas.map(a =>
        h('button', {type: 'button', class: 'linklike', onclick: () => fitArea(a)}, a.name)));
    }
  }

  function fitArea(a) {
    map.fitBounds([[a.bbox.south, a.bbox.west], [a.bbox.north, a.bbox.east]], {maxZoom: 17});
  }

  async function loadAreas() {
    areaState = 'loading'; renderAreaStatus();
    try {
      areas = await areaSource.list();
      if (!areas.length) { areaState = 'none'; renderAreaStatus(); return; }
      const loaded = await Promise.all(areas.map(a => areaSource.load(a.id)));
      if (!map) return; // the screen was closed meanwhile
      const all = new Map();
      const relations = new Map();
      for (const part of loaded) {
        for (const o of part.objects) if (!all.has(o.key)) all.set(o.key, o);
        for (const [k, r] of part.relations) relations.set(k, r);
      }
      world = {byKey: all, relations, count: all.size};
      objects.setObjects([...all.values()]);
      areaState = 'ready';
      // A fresh quest has no points yet: start where the objects are.
      if (!E.tasksOf(quest).some(hasPoint)) { fitted = true; fitArea(areas[0]); }
    } catch (error) {
      record('map.areas', errorData(error));
      areaError = error?.code || error?.message?.split(':')[0] || 'unknown';
      areaState = 'error';
    }
    renderAreaStatus(); renderHint();
  }

  function showHover(o) {
    if (!ui.hover) return;
    ui.hover.hidden = !o;
    if (!o) return;
    const details = detailsText(o);
    ui.hover.textContent = details ? `${titleText(o)} · ${details}` : titleText(o);
  }

  function pickObject(o, latlng) {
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
      h('p', {class: 'ed-obj-id'}, t('ed.obj.id'), ' ', h('code', {}, o.key), ' · ',
        h('a', {href: `https://www.openstreetmap.org/${o.type}/${o.id}`, target: '_blank', rel: 'noopener'}, t('ed.obj.open-osm'))),
      h('div', {class: 'actions'},
        h('button', {type: 'button', class: 'button primary', onclick: () => {
          const point = {lat: E.round(latlng.lat), lon: E.round(latlng.lng)};
          picked = null; objects.select(null);
          addTask(point);
        }}, t('ed.obj.task-here')),
        h('button', {type: 'button', class: 'button', onclick: () => { picked = null; objects.select(null); renderProps(); }}, t('ed.obj.close'))),
    ].filter(Boolean);
  }

  // --- center bottom: validation ---------------------------------------------------------------------------------
  function renderIssues() {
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
        const where = issue.node && order.includes(issue.node) ? t('ed.task-n', order.indexOf(issue.node) + 1)
          : issue.node === 'end' ? t('ed.finish') : '';
        return h('li', {class: `lvl-${issue.level}`},
          issue.node ? h('button', {type: 'button', class: 'linklike', onclick: () => select(issue.node)}, where) : null,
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
    ui.props.textContent = '';
    if (picked) { ui.props.append(...objectCard(picked)); return; }
    if (selected === 'end') {
      ui.props.append(h('h2', {}, t('ed.finish')),
        field(t('ed.finish-text'), h('textarea', {rows: 4, maxlength: String(LIMITS.text), value: E.finishOf(quest).text,
          oninput: e => apply(E.setFinishText(quest, e.target.value))})));
      return;
    }
    const tk = task(selected);
    if (!tk) { ui.props.append(h('p', {class: 'ed-empty'}, t('ed.select'))); return; }
    const n = E.tasksOf(quest).indexOf(tk) + 1;
    const up = patch => apply(E.updateTask(quest, tk.id, patch));
    const upProps = patch => apply(E.updateTask(quest, tk.id, patch), {props: true});
    const p = tk.place;
    const custom = !RADIUS_PRESETS.includes(p.radiusM);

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
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.f.radius')),
        choice(t('ed.f.radius'), [...RADIUS_PRESETS.map(r => [r, `${r} ${t('unit.m')}`]), ['custom', t('ed.f.custom')]],
          custom ? 'custom' : p.radiusM,
          v => upProps({place: {radiusM: v === 'custom' ? (custom ? p.radiusM : 20) : v}})),
        custom ? h('input', {type: 'number', min: String(LIMITS.radiusMin), max: String(LIMITS.radiusMax), step: '1', value: String(p.radiusM),
          'aria-label': t('ed.f.radius-m'), onchange: e => upProps({place: {radiusM: Number(e.target.value)}})}) : null),
      h('div', {class: 'ed-field'}, h('span', {}, t('ed.f.show')),
        choice(t('ed.f.show'), ['text', 'map-point', 'distance'].map(m => [m, t(`show.long.${m}`)]), tk.show.mode,
          v => upProps({show: {mode: v}}))),
      field(t('ed.f.button'), h('input', {value: tk.complete.button, maxlength: String(LIMITS.button),
        oninput: e => up({complete: {button: e.target.value}})}), t('ed.f.button-hint')),
      mode === 'advanced' ? h('fieldset', {class: 'ed-adv'},
        h('legend', {}, t('ed.mode.advanced')),
        coordField(tk, upProps),
        field(t('ed.f.player-radius'), h('input', {type: 'number', min: '0', max: String(LIMITS.playerRadiusMax), value: String(p.playerRadiusM),
          onchange: e => upProps({place: {playerRadiusM: Number(e.target.value)}})}), t('ed.f.player-radius-hint')),
        field(t('ed.f.exit'), h('input', {type: 'number', min: '0', max: String(LIMITS.exitBufferMax), value: String(p.exitBufferPct),
          onchange: e => upProps({place: {exitBufferPct: Number(e.target.value)}})}), t('ed.f.exit-hint'))) : null,
      h('p', {class: 'ed-next'}, t('ed.next'), ' ', h('b', {}, nextLabel(tk))),
      h('button', {type: 'button', class: 'button danger', onclick: () => {
        if (!confirm(t('ed.delete-confirm', tk.title || t('ed.task-n', n)))) return;
        selected = null;
        apply(E.removeTask(quest, tk.id), {props: true});
      }}, t('ed.delete'))].filter(Boolean));
  }

  function coordField(tk, upProps) {
    const value = hasPoint(tk) ? `${tk.place.lat}, ${tk.place.lon}` : '';
    const msg = h('small', {}, t('ed.f.coords-hint'));
    const input = h('input', {value, placeholder: '50.97, 11.02', onchange: e => {
      const pt = E.parseCoordinates(e.target.value);
      if (!pt) { msg.textContent = t('ed.f.coords-bad'); msg.dataset.bad = '1'; return; }
      fitted = false;
      upProps({place: pt});
      if (map) map.setView([pt.lat, pt.lon], Math.max(map.getZoom(), 16));
    }});
    return h('label', {class: 'ed-field'}, h('span', {}, t('ed.f.coords')), input, msg);
  }

  function nextLabel(tk) {
    const tasks = E.tasksOf(quest);
    const i = tasks.indexOf(tk);
    return i < tasks.length - 1 ? `${t('ed.task-n', i + 2)} · «${tasks[i + 1].title || t('ed.untitled')}»` : t('ed.finish');
  }

  // --- open / close ----------------------------------------------------------------------------------------------
  async function open(id) {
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
    if (check.issues.some(i => i.code === 'quest.format-version')) { root.textContent = issueText(check.issues[0]); return; }
    selected = E.tasksOf(quest)[0]?.id ?? null;
    fitted = false; map = null; dirty = false; picked = null; objects = null; ui.layerList = null; ui.areaStatus = null; ui.hover = null;
    stack = loadStack(quest.id) || []; drawn = [];
    for (const k of Object.keys(panes)) delete panes[k];
    build();
    setMode(mode);
    renderList(); renderIssues(); renderHint(); renderProps();
    showSave('saved');
    await startMap();
  }

  // Leaving the screen: write what is pending.
  function close() {
    if (dirty) saveNow();
    map?.remove();
    map = null;
    objects = null;
  }

  return {open, close, get quest() { return quest; }, flush: saveNow};
}

// The scenario editor (owner «да» 2026-11-29, docs/SCENARIO_LANGUAGE.md §0): Blockly blocks on the left, our map on
// the right, «Показать код JS», «Проверить», «Сохранить», «Играть» (the lab). The blocks are kept as Blockly JSON
// next to the generated JavaScript (quest.script = {code, blocks}); the phone runs the code in the sandbox.
// #script — the demo quest (no sign-in, kept in this browser); #script/<quest id> — an organizer's quest.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {record, errorData} from '../diagnostics.js';
import {createAreaSource} from '../map/areas.js';
import {createObjectLayer} from '../map/layer.js';
import {demoQuest} from '../engine/demo.js';
import {toV2} from '../engine/v2.js';
import {defineGameBlocks, migrateSlots, toolbox, stepChoices, varChoices, itemChoices, classChoices, zoneChoices, miniChoices, charChoices, actChoices, hudChoices, EVENT_BLOCKS} from './blocks.js';
import {buildReport, reportMarkdown} from './analyze.js';
import {attachLibrary} from './library.js';
import {displayVersion} from '../version.js';

// Blockly from the same CDN as Leaflet, an exact version (the editor is for a computer with a connection; the phone
// runs only the generated code, which needs no Blockly).
export const BLOCKLY = 'https://unpkg.com/blockly@12.5.1/';
export const DEMO_KEY = 'qg.demo.script';
let blocklyPromise = null;

function script(src) {
  return new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), {src, async: false});
    s.onload = resolve; s.onerror = () => reject(Object.assign(new Error(`load ${src}`), {code: 'editor/blockly-load'}));
    document.head.append(s);
  });
}
export function loadBlockly() {
  blocklyPromise ??= (async () => {
    for (const f of ['blockly_compressed.js', 'blocks_compressed.js', 'javascript_compressed.js', 'msg/ru.js']) await script(BLOCKLY + f);
    return {Blockly: globalThis.Blockly, js: globalThis.javascript?.javascriptGenerator ?? globalThis.Blockly.JavaScript};
  })();
  blocklyPromise.catch(() => { blocklyPromise = null; });
  return blocklyPromise;
}

/** Blocks of the demo quest's script (the same as its code in public/engine/demo.js). */
function demoBlocks() {
  const text = s => ({shadow: {type: 'text', fields: {TEXT: s}}});
  return {blocks: {languageVersion: 0, blocks: [
    {type: 'qg_on_start', x: 20, y: 20, inputs: {DO: {block: {type: 'qg_say', inputs: {TEXT: text(t('blk.demo.hello'))}}}}},
    {type: 'qg_on_done', x: 20, y: 170, fields: {STEP: 't1'}, inputs: {DO: {block: {type: 'controls_if', inputs: {
      IF0: {block: {type: 'logic_compare', fields: {OP: 'LT'}, inputs: {A: {block: {type: 'qg_random'}}, B: {block: {type: 'math_number', fields: {NUM: 0.5}}}}}},
      DO0: {block: {type: 'qg_say', inputs: {TEXT: text(t('blk.demo.coin'))}}},
    }}}}},
  ]}};
}

export function scriptEditorView(root, {ensureCloud, leaflet, areaSource = createAreaSource(), storage = globalThis.localStorage, blockly = loadBlockly} = {}) {
  let B = null, js = null, ws = null, L = null, map = null, quest = null, questId = null, cloud = null;
  let pins = new Map(), dirty = false, saving = false, lastReport = null;
  const ui = {};

  const code = () => (ws && js ? js.workspaceToCode(ws) : '');

  function build() {
    root.textContent = '';
    ui.status = h('span', {class: 'ed-save', role: 'status', 'aria-live': 'polite'});
    ui.blocks = h('div', {class: 'se-blocks'});
    ui.map = h('div', {class: 'se-map', 'aria-label': t('ed.map')});
    ui.panel = h('div', {class: 'se-panel'});
    const btn = (key, fn, cls = 'button') => h('button', {type: 'button', class: cls, onclick: fn}, t(key));
    root.append(
      h('header', {class: 'ed-bar'},
        h('a', {class: 'ed-back', href: questId ? `#edit/${questId}` : '#organizer'}, t(questId ? 'se.back' : 'ed.back')),
        h('b', {class: 'lab-title'}, t('se.title', quest.title || '')),
        ui.status,
        h('div', {class: 'se-actions'}, btn('se.check', () => check(false)), btn('se.code', showCode), btn('se.save', () => save()), btn('se.play', play, 'button primary'))),
      h('div', {class: 'se-body'}, ui.blocks, h('div', {class: 'se-side'}, ui.map, ui.panel)));
  }

  function setStatus(key, ...args) { ui.status.textContent = key ? t(key, ...args) : ''; }

  // --- checks and code ------------------------------------------------------------------------------------------
  // What only the editor sees: blocks outside events, empty dropdowns.
  function blockFindings() {
    const out = [];
    const loose = ws.getTopBlocks(false).filter(b => !EVENT_BLOCKS[b.type] && !/^procedures_def/.test(b.type) && b.type !== 'qg_pure' && !b.isShadow());
    if (loose.length) out.push({level: 'warning', kind: 'logic', code: 'an.loose', params: {n: loose.length}});
    for (const b of ws.getAllBlocks(false)) {
      const block = t(`blk.${b.type}`);
      if (b.getField('STEP') && !b.getFieldValue('STEP')) out.push({level: 'error', kind: 'build', code: 'an.block-no-step', params: {block}});
      if (b.getField('VAR') && !b.getFieldValue('VAR')) out.push({level: 'error', kind: 'build', code: 'an.block-no-var', params: {block}});
    }
    return out;
  }
  // «Проверить» — the build without the robot; «Играть» — with the robot (owner «да» 2026-11-29).
  function check(robot = false) {
    const report = buildReport(quest, code(), {extra: blockFindings(), robot});
    lastReport = report;
    showReport(report);
    return report;
  }
  function showReport(report) {
    ui.panel.textContent = '';
    const errors = report.findings.filter(f => f.level === 'error').length;
    ui.panel.append(h('h3', {}, t('an.title')), h('p', {class: errors ? 'se-problems' : 'se-ok'}, t('an.summary', {errors, warnings: report.findings.length - errors})));
    if (report.robot) {
      const total = report.robot.finishes.reached.length + report.robot.finishes.never.length;
      ui.panel.append(h('p', {class: 'ed-note'}, t('an.robot', {states: report.robot.states, reached: report.robot.finishes.reached.length, total})));
    }
    for (const kind of ['build', 'run', 'logic']) {
      const list = report.findings.filter(f => f.kind === kind);
      if (!list.length) continue;
      ui.panel.append(h('h4', {}, t(`an.kind.${kind}`)), h('ul', {class: 'se-findings'}, list.map(f =>
        h('li', {class: f.level === 'error' ? 'is-error' : 'is-warning'}, `${f.level === 'error' ? '❌' : '⚠️'} ${t(f.code, f.params)}`))));
    }
    const buttons = h('div', {class: 'se-report-actions'});
    if (report.findings.length) buttons.append(h('button', {type: 'button', class: 'button', onclick: copyReport}, t('an.copy')));
    if (report.robot && !report.findings.some(f => f.level === 'error' && f.kind === 'build')) {
      buttons.append(h('button', {type: 'button', class: 'button primary', onclick: () => goPlay()}, t('an.play-anyway')));
    } else if (report.robot) buttons.append(h('p', {class: 'se-problems'}, t('an.blocked')));
    ui.panel.append(buttons);
  }
  async function copyReport() {
    const text = reportMarkdown(lastReport, {quest, code: code(), version: displayVersion, t});
    try { await navigator.clipboard.writeText(text); setStatus('an.copied'); }
    catch { setStatus('an.copy-failed'); ui.panel.append(h('pre', {class: 'se-code'}, text)); }
  }
  function showCode() {
    ui.panel.textContent = '';
    ui.panel.append(h('h3', {}, t('se.code')), h('p', {class: 'ed-note'}, t('se.code-note')), h('pre', {class: 'se-code'}, code() || t('se.code-empty')));
  }

  // --- save and play --------------------------------------------------------------------------------------------
  async function save() {
    if (!ws || saving) return false;
    saving = true;
    setStatus('se.saving');
    try {
      const next = {code: code(), blocks: B.serialization.workspaces.save(ws)};
      if (!questId) { storage?.setItem(DEMO_KEY, JSON.stringify(next)); }
      else {
        quest = {...quest, script: next};
        await cloud.saveQuest(quest);
      }
      dirty = false;
      setStatus('se.saved');
      return true;
    } catch (error) {
      record('editor.save', errorData(error));
      setStatus('se.save-error', error?.code || 'unknown');
      return false;
    } finally { saving = false; }
  }
  // «▶ Играть» = build + robot + logic check → report; clean → the lab at once, otherwise the report stays on screen.
  async function play() {
    const report = check(true);
    if (report.findings.length) return;
    setStatus('an.clean');
    await goPlay();
  }
  async function goPlay() {
    if (await save()) location.hash = questId ? `#lab/${questId}` : '#lab';
  }

  // --- the map: steps of the quest; click a step → its «выполнено» block; a selected block shows its step --------
  async function startMap() {
    L = await leaflet();
    map = L.map(ui.map, {zoomControl: true, maxZoom: 20});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
    const places = quest.nodes.filter(n => Number.isFinite(n.place?.lat));
    places.forEach((n, i) => {
      const m = L.marker([n.place.lat, n.place.lon], {title: n.title || n.id, keyboard: true,
        icon: L.divIcon({className: '', html: `<span class="ed-pin"><b>${i + 1}</b></span>`, iconSize: [34, 34], iconAnchor: [17, 34]})}).addTo(map);
      m.bindTooltip(`${n.title || n.id} (${n.id})`, {direction: 'top', offset: [0, -30]});
      m.on('click', () => addEventFor(n.id));
      pins.set(n.id, m);
    });
    if (places.length) map.fitBounds(L.latLngBounds(places.map(n => [n.place.lat, n.place.lon])).pad(0.3), {maxZoom: 17});
    else map.setView([50.98, 11.03], 15);
    try {
      const areas = await areaSource.list();
      const first = places[0]?.place;
      const area = areas.find(a => first && first.lat >= a.bbox.south && first.lat <= a.bbox.north && first.lon >= a.bbox.west && first.lon <= a.bbox.east) || areas[0];
      if (area && map) {
        const built = await areaSource.load(area.id);
        const layer = createObjectLayer(L, map, {interactive: false});
        layer.setObjects(built.objects); layer.setOverlay(true); layer.setVisible(true);
      }
    } catch (error) { record('editor.areas', errorData(error)); }
    setTimeout(() => map?.invalidateSize(), 0);
  }
  function addEventFor(step) {
    if (!ws) return;
    const block = ws.newBlock('qg_on_done');
    block.setFieldValue(step, 'STEP');
    block.initSvg(); block.render();
    const m = ws.getMetrics();
    block.moveBy(m.viewLeft + 40, m.viewTop + 40);
    block.select();
    setStatus('se.added', step);
  }
  function showStepOf(block) {
    for (const m of pins.values()) m.getElement()?.classList.remove('is-hot');
    const step = block?.getField?.('STEP') ? block.getFieldValue('STEP') : null;
    const pin = step && pins.get(step);
    if (pin) { pin.getElement()?.classList.add('is-hot'); map?.panTo(pin.getLatLng()); }
  }

  async function open(id) {
    close();
    questId = id || null;
    root.textContent = t('se.loading');
    try {
      if (questId) {
        cloud = await ensureCloud?.();
        if (!cloud) { location.hash = '#organizer'; return; }
        quest = toV2(await cloud.loadQuest(questId));
        if (!quest) { root.textContent = t('lab.old-format'); return; }
      } else {
        const areas = await areaSource.list().catch(() => []);
        quest = demoQuest(areas[0]?.bbox || {south: 50.97, west: 11.0, north: 50.99, east: 11.04});
      }
      ({Blockly: B, js} = await blockly());
    } catch (error) {
      record('editor.open', errorData(error));
      root.textContent = t('se.load-error', error?.code || 'unknown');
      return;
    }
    build();
    defineGameBlocks(B, js, {steps: () => stepChoices(quest), vars: () => varChoices(quest), items: () => itemChoices(quest), classes: () => classChoices(quest), zones: () => zoneChoices(quest), minis: () => miniChoices(quest), chars: () => charChoices(quest), acts: () => actChoices(quest), hud: () => hudChoices(quest)});
    ws = B.inject(ui.blocks, {toolbox: toolbox(), media: `${BLOCKLY}media/`, trashcan: true, scrollbars: true,
      zoom: {controls: true, wheel: true, startScale: 0.9}, grid: {spacing: 24, length: 2, colour: '#e3e7e1', snap: true}});
    let saved = questId ? quest.script : null;
    if (!questId) { try { saved = JSON.parse(storage?.getItem(DEMO_KEY) || 'null'); } catch { saved = null; } }
    try {
      if (saved?.blocks) B.serialization.workspaces.load(migrateSlots(structuredClone(saved.blocks)), ws);
      else if (!questId) B.serialization.workspaces.load(demoBlocks(), ws);
      else if (saved?.code) ui.panel.append(h('p', {class: 'ed-note'}, t('se.code-only')));
    } catch (error) { record('editor.blocks', errorData(error)); setStatus('se.blocks-error'); }
    attachLibrary(B, ws, {host: ui.blocks}); // K5: without sign-in the library works with files
    let loading = true; // loading the saved blocks fires change events too: not «unsaved»
    ws.addChangeListener(e => {
      if (e.type === B.Events.SELECTED) showStepOf(e.newElementId ? ws.getBlockById(e.newElementId) : null);
      if (!e.isUiEvent && !loading) { dirty = true; setStatus('se.unsaved'); }
    });
    setTimeout(() => { loading = false; }, 0);
    root.dataset.ready = '1';
    check();
    startMap().catch(error => { record('editor.map', errorData(error)); ui.map.textContent = t('ed.map-error'); });
  }

  function close() {
    ws?.dispose(); ws = null;
    map?.remove(); map = null; pins = new Map();
    delete root.dataset.ready;
  }

  return {open, close, get dirty() { return dirty; }, get code() { return code(); }, save};
}

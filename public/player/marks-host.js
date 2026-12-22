// «Мои пометки» (D-100 step 1, owner 2026-12-22): the host of the shapes tool (marks.js, carried over from Trip Group)
// on the player's map. It builds the tool's bar and label dialog inside the map, keeps the shapes on this phone
// (localStorage, one list for all quests: marks are about the ground, not about a scenario) and hands marks.js the small context it needs. Step 2 (team marks) will swap
// the local store for a team collection; marks.js stays as it is.
import {t} from '../i18n.js';
import * as marks from './marks.js';

// Trip Group's palette (its app.js): eleven map-readable colours, the last one near-black for text
export const PALETTE = Object.freeze(['#e53935', '#fb8c00', '#fdd835', '#43a047', '#00897b', '#1e88e5', '#3949ab', '#8e24aa', '#d81b60', '#6d4c41', '#212121']);
export const MARKS_LIMIT = 500;

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));

/** The local store: a list of shapes per quest in localStorage (pure enough to test with a fake storage). */
export function createLocalStore(storage, key, onChange = () => {}, now = () => Date.now()) {
  let items = [];
  try { const v = JSON.parse(storage?.getItem(key) || '[]'); if (Array.isArray(v)) items = v.filter(s => s && typeof s.id === 'string' && marks.KINDS.includes(s.kind)); } catch { items = []; }
  let seq = 0;
  const save = () => { try { storage?.setItem(key, JSON.stringify(items)); } catch { /* a full storage keeps the marks until reload */ } onChange(items); };
  return {
    list: () => items.slice(),
    add(fields) {
      if (items.length >= MARKS_LIMIT) return null;
      const id = `m${now().toString(36)}${(seq++).toString(36)}`;
      items = [...items, {...fields, id, t: now()}];
      save(); return id;
    },
    update(id, patch) { items = items.map(s => (s.id === id ? {...s, ...patch, id, t: s.t} : s)); save(); },
    remove(id) { items = items.filter(s => s.id !== id); save(); },
  };
}

function markup() {
  const T = k => esc(t(`marks.${k}`));
  const tools = marks.KINDS.map(k => `<button type="button" class="button" data-sk="${k}">${marks.icon(k)} <span>${T(`shape_${k}`)}</span></button>`).join('');
  return `
<div id="shape-bar" class="shape-bar hidden">
  <div class="sb-row sb-full"><span id="sb-info" class="sb-grow"></span><button type="button" id="sb-collapse" class="button" title="▾" aria-label="${T('collapse')}">▾</button><button type="button" id="sb-close" class="button" aria-label="${T('close')}">✕</button></div>
  <div id="sb-mini" class="sb-row">
    <span id="sbm-info" class="sb-grow"></span>
    <button type="button" id="sbm-undo" class="button" title="↶">↶</button>
    <button type="button" id="sbm-cancel" class="button" title="✕">✕</button>
    <button type="button" id="sbm-finish" class="button is-primary" title="✓">✓</button>
    <button type="button" id="sbm-open" class="button" title="▴" aria-label="${T('expand')}">▴</button>
  </div>
  <div id="sb-tools" class="sb-tools">${tools}<button type="button" id="sb-cut" class="button">✂ <span>${T('shpCut')}</span></button></div>
  <div id="sb-active" class="sb-row hidden">
    <button type="button" id="sb-undo" class="button">↶</button>
    <button type="button" id="sb-cancel" class="button">${T('cancel')}</button>
    <button type="button" id="sb-finish" class="button is-primary sb-grow">${T('doneBtn')}</button>
  </div>
  <div id="sb-style" class="sb-row sb-style">
    <div id="sb-colors" class="sb-swatches"></div>
    <select id="sb-weight"><option value="2">2 px</option><option value="3">3 px</option><option value="4">4 px</option><option value="6">6 px</option><option value="8">8 px</option></select>
    <select id="sb-dash"><option value="solid">━━━</option><option value="dashed">╍╍╍</option><option value="dotted">┈┈┈</option></select>
    <select id="sb-fill"><option value="0">▢ 0%</option><option value="0.1">▣ 10%</option><option value="0.2">▣ 20%</option><option value="0.35">▣ 35%</option><option value="0.5">▣ 50%</option></select>
  </div>
</div>
<div id="dlg-shape" class="shape-dlg hidden">
  <div class="shape-card">
    <h3 id="sl-title"></h3>
    <input id="sl-text" maxlength="60" placeholder="${T('shpLabelText')}" autocomplete="off">
    <div class="sb-row"><span>${T('fontSize')}</span>
      <button id="sl-minus" class="button" type="button">−</button>
      <input id="sl-size" type="number" min="1" max="28" step="1" inputmode="numeric" style="width:4.5em">
      <button id="sl-plus" class="button" type="button">＋</button><span>px</span>
      <span id="sl-prev" class="sl-prev">Аа</span></div>
    <div id="sl-colors" class="sb-swatches"></div>
    <div id="sl-line">
      <div class="sb-row"><span>${T('lblSide')}</span>
        <select id="sl-side"><option value="above">${T('lblAbove')}</option><option value="on">${T('lblOn')}</option><option value="below">${T('lblBelow')}</option></select></div>
      <label class="sb-check"><input type="checkbox" id="sl-repeat"> <span>${T('lblRepeat')}</span></label>
      <label class="sb-check"><input type="checkbox" id="sl-flip"> <span>${T('lblFlip')}</span></label>
    </div>
    <div id="sl-area" class="sb-row"><span>${T('lblPos')}</span><select id="sl-pos"></select></div>
    <div class="sb-row"><span>${T('lblLook')}</span>
      <select id="sl-look"><option value="halo">${T('lblHalo')}</option><option value="box">${T('lblBox')}</option></select></div>
    <label id="sl-rotrow"><span>${T('lblRotate')}: <strong id="sl-rotv"></strong></span>
      <input id="sl-rot" type="range" min="-180" max="180" step="5" value="0"></label>
    <label id="sl-mrow" class="sb-check"><input type="checkbox" id="sl-measure"> <span>${T('lblMeasure')}</span> <span id="sl-mval"></span></label>
    <p id="sl-msg" class="sl-msg"></p>
    <div class="sb-row"><button id="sl-cancel" class="button" type="button">${T('cancel')}</button><button id="sl-save" class="button is-primary sb-grow" type="button">${T('save')}</button></div>
  </div>
</div>`;
}

/**
 * Attach «Мои пометки» to a Leaflet map. host — the map's own element (the bar and the dialog live inside it);
 * key — the list's key in the storage; say(text) — the map's short message line; loadTool() — resolves true when
 * Leaflet-Geoman is there (without it the marks are shown but cannot be drawn).
 */
export function attachMarks(L, map, host, {key = 'qg.marks.mine', storage = globalThis.localStorage, say = () => {}, loadTool = async () => false, onBusy = () => {}} = {}) {
  const ui = document.createElement('div');
  ui.className = 'pmarks';
  ui.innerHTML = markup();
  host.append(ui);
  L.DomEvent.disableClickPropagation(ui);
  L.DomEvent.disableScrollPropagation(ui);
  const store = createLocalStore(storage, key, items => marks.setShapes(items));
  const dateFmt = new Intl.DateTimeFormat('ru', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const ctx = {
    map, root: ui, questId: 'mine', store, PALETTE,
    tx: (k, ...a) => t(`marks.${k}`, ...a), lang: () => 'ru', esc, toast: say,
    dateTime: ms => (Number.isFinite(ms) ? dateFmt.format(new Date(ms)) : ''),
    canManage: () => true, scale: () => 1,
  };
  let ready = false;
  const start = loadTool().catch(() => false).then(ok => {
    ready = true;
    // Geoman gives map.pm only to maps made after it loaded (its L.Map init hook); the player's map is made first so it
    // shows at once, offline too — so the hook's own step is done here: new L.PM.Map(map).
    if (ok && globalThis.L?.PM?.Map && !map.pm) map.pm = new L.PM.Map(map);
    ok = Boolean(map.pm);
    marks.init(ctx);
    ui.querySelector('#sb-close')?.addEventListener('click', () => onBusy(false));
    marks.setShapes(store.list());
    return ok;
  });
  return {
    /** ✏️: open or close the drawing bar (the first tap waits for the drawing library). */
    async toggle() {
      await start;
      if (marks.isOpen()) { marks.close(); onBusy(false); return false; }
      if (!marks.available()) { say(t('marks.shpNoLib')); return false; }
      marks.open(); onBusy(true); return true;
    },
    isOpen: () => ready && marks.isOpen(),
    count: () => store.list().length,
  };
}

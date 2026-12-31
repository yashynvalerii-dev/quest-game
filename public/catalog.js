// «📚 Каталог сценариев» (owner 2026-12-30): the scenarios the scenarist and Claude publish in the open repository
// quest-game-scenarios/CATALOG — a card each (icon, title, short description, section, area, status, version) and one
// «Импорт» that hands the file to the usual import check. The pattern of template galleries (GDevelop examples, the
// Roblox Studio Toolbox): a manifest lists the items, the tool shows and imports them.
import {h} from './ui/h.js';
import {t} from './i18n.js';
import {openImport} from './import.js';
import {record, errorData} from './diagnostics.js';
import {openAroundMe} from './world/around-me-ui.js';

export const CATALOG_BASE = 'https://raw.githubusercontent.com/yashynvalerii-dev/quest-game-scenarios/main/CATALOG/';
export const CATALOG_PAGE = 'https://github.com/yashynvalerii-dev/quest-game-scenarios/tree/main/CATALOG';
export const SECTIONS = ['all', 'quest', 'training', 'demo'];
/** Templates the site can lay out around the player (D-088): «📍 Собрать вокруг меня». */
export const GENERATORS = ['kordon-v1'];

/** The catalog as received → its items, cleaned (unknown fields dropped, the newest first). */
export function cleanCatalog(raw) {
  const list = Array.isArray(raw?.items) ? raw.items : [];
  return list.filter(i => i && typeof i.slug === 'string' && /^[a-z0-9-]{1,60}$/.test(i.slug) && typeof i.file === 'string' && /^items\/[a-z0-9-]+\/quest\.json$/.test(i.file))
    .map(i => ({slug: i.slug, title: String(i.title || i.slug).slice(0, 80), icon: String(i.icon || '📄').slice(0, 4), description: String(i.description || '').slice(0, 220),
      section: SECTIONS.includes(i.section) ? i.section : 'quest', area: String(i.area || '').slice(0, 60), author: String(i.author || ''), status: ['draft', 'lab', 'field'].includes(i.status) ? i.status : 'draft',
      version: String(i.version || ''), updated: String(i.updated || ''), questId: String(i.questId || ''), questTitle: String(i.questTitle || ''), file: i.file,
      generator: GENERATORS.includes(i.generator) ? i.generator : ''}))
    .sort((a, b) => b.updated.localeCompare(a.updated) || a.title.localeCompare(b.title));
}

/** Filter by search words, section and area. */
export function filterCatalog(items, {query = '', section = 'all', area = ''} = {}) {
  const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
  const words = norm(query).split(/\s+/).filter(Boolean);
  return items.filter(i => (section === 'all' || i.section === section) && (!area || i.area === area)
    && words.every(w => norm(`${i.title} ${i.description} ${i.area}`).includes(w)));
}

/** Against the organizer's quests: 'new' | 'have' (same title) | 'update' (same id, another title — another version). */
export function mineState(item, mine) {
  const q = mine.find(m => m.id === item.questId);
  if (!q) return 'new';
  return q.title === item.questTitle ? 'have' : 'update';
}

export function openCatalog({cloud, onSaved, fetcher = globalThis.fetch?.bind(globalThis)}) {
  let items = [], mine = [], state = {query: '', section: 'all', area: ''};
  const list = h('div', {class: 'cat-list', role: 'list'});
  const status = h('p', {class: 'muted', role: 'status'}, t('cat.loading'));
  const search = h('input', {type: 'search', class: 'cat-search', placeholder: t('cat.search'), 'aria-label': t('cat.search'), oninput: e => { state.query = e.target.value; paint(); }});
  const chips = h('div', {class: 'cat-chips', role: 'group', 'aria-label': t('cat.section')});
  const area = h('select', {class: 'cat-area', 'aria-label': t('cat.area'), onchange: e => { state.area = e.target.value; paint(); }});

  function paint() {
    chips.replaceChildren(...SECTIONS.map(s => h('button', {type: 'button', class: `button${state.section === s ? ' is-on' : ''}`, 'aria-pressed': String(state.section === s),
      onclick: () => { state.section = s; paint(); }}, t(`cat.sec.${s}`))));
    const areas = [...new Set(items.map(i => i.area).filter(Boolean))].sort();
    area.replaceChildren(h('option', {value: ''}, t('cat.area.all')), ...areas.map(a => h('option', {value: a, selected: a === state.area}, a)));
    const shown = filterCatalog(items, state);
    status.textContent = items.length ? t('cat.count', shown.length, items.length) : status.textContent;
    list.replaceChildren(...shown.map(card));
  }
  function card(i) {
    const st = mineState(i, mine);
    return h('article', {class: 'cat-card', role: 'listitem'},
      h('div', {class: 'cat-icon', 'aria-hidden': 'true'}, i.icon),
      h('div', {class: 'cat-body'},
        h('h3', {}, i.title, i.version ? h('small', {}, ` v${i.version}`) : null),
        h('p', {class: 'cat-meta'}, [t(`cat.sec.${i.section}`), i.area, t(`cat.status.${i.status}`), i.author ? t(`cat.by.${i.author === 'claude' ? 'claude' : 'scenarist'}`) : '', i.updated.split('-').reverse().join('.')].filter(Boolean).join(' · ')),
        i.description ? h('p', {class: 'cat-desc'}, i.description) : null,
        h('div', {class: 'actions'},
          h('button', {type: 'button', class: `button${st === 'have' ? '' : ' primary'}`, onclick: e => take(i, e.currentTarget)}, t(`cat.take.${st}`)),
          i.generator ? h('button', {type: 'button', class: 'button primary', onclick: e => take(i, e.currentTarget, true)}, t('cat.around')) : null,
          st !== 'new' ? h('small', {class: `cat-mine is-${st}`}, t(`cat.mine.${st}`)) : null)));
  }
  async function take(i, btn, around = false) {
    btn.disabled = true;
    try {
      const r = await fetcher(`${CATALOG_BASE}${i.file}`, {cache: 'no-store'});
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      dialog.close();
      if (around) { openAroundMe({cloud, onSaved, templateText: text, item: i}); return; }
      openImport({cloud, onSaved, text, from: `${i.icon} ${i.title}${i.version ? ` v${i.version}` : ''}`});
    } catch (error) {
      record('catalog.take', errorData(error));
      btn.disabled = false;
      status.textContent = t('cat.take-failed', error?.message || 'error');
    }
  }
  async function load() {
    try {
      const [r, q] = await Promise.all([fetcher(`${CATALOG_BASE}catalog.json`, {cache: 'no-store'}), cloud?.listQuests?.().catch(() => []) ?? []]);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      items = cleanCatalog(await r.json());
      mine = q || [];
      if (!items.length) status.textContent = t('cat.empty');
      paint();
    } catch (error) {
      record('catalog.load', errorData(error));
      status.textContent = t('cat.failed', error?.message || 'error');
    }
  }
  const dialog = h('dialog', {class: 'imp cat'},
    h('h2', {}, t('cat.title')),
    h('p', {class: 'muted'}, t('cat.lead'), ' ', h('a', {href: CATALOG_PAGE, target: '_blank', rel: 'noopener'}, t('cat.page'))),
    search, h('div', {class: 'cat-filters'}, chips, area), status, list,
    h('div', {class: 'actions'}, h('button', {type: 'button', class: 'button', onclick: () => dialog.close()}, t('imp.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  load();
  return dialog;
}

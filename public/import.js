// «Загрузить сценарий» (owner 2026-11-21): a quest JSON of format v2 or a Node-RED export drawn with the Quest Game
// palette (converted by quest/nodered.js), pasted or picked as a file, checked by the validator and saved to the
// organizer's quests. Drafts are saved even with errors: the organizer fixes them (points!) later. A quest imported
// again keeps the places and participants set in the constructor.
import {h} from './ui/h.js';
import {t, issueText} from './i18n.js';
import {validateQuest, FORMAT} from './quest/format.js';
import {isNodeRedExport, nodeRedToQuest, keepPlaces, placeChanges, PALETTE_FILE, PALETTE_VERSION, EXAMPLE_FILE} from './quest/nodered.js';
import {record, errorData} from './diagnostics.js';

/** The recipe «Прибор» as a ready quest (STUDIO_GUIDE 3.9). */
export const DEVICE_EXAMPLE = '/downloads/example-device.json';

/** Text → {kind: 'quest' | 'node-red' | 'unknown' | 'broken', data, error}. */
export function readScenario(text) {
  let data;
  try { data = JSON.parse(String(text ?? '').trim()); } catch (error) { return {kind: 'broken', error: String(error.message || error)}; }
  if (isNodeRedExport(data)) return {kind: 'node-red', data};
  if (data && typeof data === 'object' && data.format === FORMAT) {
    // Hand-written files may omit a task's revision (fresh import = 1) and show (default: text only).
    if (Array.isArray(data.nodes)) for (const n of data.nodes) if (n?.type === 'task') { if (n.revision === undefined) n.revision = 1; if (n.show === undefined) n.show = {mode: 'text'}; }
    return {kind: 'quest', data};
  }
  return {kind: 'unknown', data};
}

export function openImport({cloud, onSaved, text = '', from = ''}) {
  const area = h('textarea', {class: 'imp-text', rows: 12, spellcheck: false, placeholder: t('imp.placeholder'), 'aria-label': t('imp.title')});
  const file = h('input', {type: 'file', accept: '.json,application/json', onchange: async e => {
    const f = e.target.files?.[0];
    if (f) { area.value = await f.text(); check(); }
  }});
  const out = h('div', {class: 'imp-out', role: 'status'});
  const save = h('button', {type: 'button', class: 'button primary', disabled: true, onclick: () => doSave()}, t('imp.save'));
  let current = null;

  function check() {
    out.textContent = '';
    current = null;
    save.disabled = true;
    const r = readScenario(area.value);
    if (r.kind === 'broken') { out.append(h('p', {class: 'imp-bad'}, t('imp.broken', r.error))); return; }
    if (r.kind !== 'quest' && r.kind !== 'node-red') { out.append(h('p', {class: 'imp-bad'}, t('imp.unknown'))); return; }
    let q = r.data;
    if (r.kind === 'node-red') {
      const c = nodeRedToQuest(r.data);
      const bad = c.problems.filter(p => p.level === 'error');
      if (c.problems.length) {
        out.append(h('ul', {}, c.problems.map(p => h('li', {class: `lvl-${p.level}`}, p.node ? h('b', {}, `${p.node}: `) : '', issueText(p)))));
      }
      // Errors of the drawing itself (foreign blocks, two quests, bad ids) are fixed in Node-RED before saving.
      if (!c.quest || bad.length) { out.append(h('p', {class: 'imp-bad'}, t('imp.fix-in-node-red', bad.length || 1))); return; }
      q = c.quest;
      out.append(h('p', {class: 'muted'}, t('imp.from-node-red')));
    }
    const v = validateQuest(q);
    if (v.issues.some(i => i.code === 'quest.format-version' || i.code === 'quest.format' || i.code === 'quest.not-object' || i.code === 'quest.nodes')) {
      out.append(h('p', {class: 'imp-bad'}, issueText(v.issues[0])));
      return;
    }
    if (!/^[a-z0-9_-]{1,40}$/.test(String(q.id))) { out.append(h('p', {class: 'imp-bad'}, t('imp.bad-id'))); return; }
    current = q;
    save.disabled = false;
    const tasks = q.nodes.filter(n => n.type === 'task');
    const errors = v.issues.filter(i => i.level === 'error');
    out.append(
      h('p', {}, h('b', {}, q.title || q.id), ' · ', t('imp.summary', tasks.length, q.nodes.length, (q.edges || []).length)),
      h('p', {class: errors.length ? 'imp-bad' : 'imp-ok'}, errors.length ? t('ed.check.errors', errors.length, v.issues.length - errors.length) : t('ed.check.ok')),
      v.issues.length ? h('ul', {}, v.issues.slice(0, 30).map(i => h('li', {class: `lvl-${i.level}`},
        i.node ? h('b', {}, `${q.nodes.find(n => n.id === i.node)?.title || i.node}: `) : '', issueText(i)))) : '',
      errors.length ? h('p', {class: 'muted'}, t('imp.save-anyway')) : '');
  }

  async function doSave() {
    if (!current) return;
    save.disabled = true;
    try {
      const existing = await cloud.loadQuest(current.id).catch(() => null);
      // Points of the scheme win over the saved ones; say which ones move before replacing (owner 2026-11-22).
      const moves = placeChanges(current, existing).map(c => t('imp.moves-one', c.title || c.id, c.m)).join('\n');
      if (existing && !confirm(t('imp.overwrite', existing.title || current.id) + (moves ? `\n\n${t('imp.moves')}\n${moves}` : ''))) { save.disabled = false; return; }
      await cloud.saveQuest({...keepPlaces(current, existing), status: 'draft'});
      dialog.close();
      onSaved?.(current.id);
    } catch (error) {
      record('import.save', errorData(error));
      out.append(h('p', {class: 'imp-bad'}, t('imp.save-error', error?.code || error?.message || 'unknown')));
      save.disabled = false;
    }
  }

  area.addEventListener('input', () => { clearTimeout(area._t); area._t = setTimeout(check, 400); });
  const dialog = h('dialog', {class: 'imp'},
    h('h2', {}, t('imp.title')),
    h('p', {class: 'muted'}, t('imp.lead')),
    h('p', {class: 'imp-links'},
      h('a', {href: PALETTE_FILE, download: ''}, t('imp.palette', PALETTE_VERSION)), ' · ',
      h('a', {href: EXAMPLE_FILE, download: ''}, t('imp.example')), ' · ',
      // the recipe «Прибор» (owner 14.12): a ready quest — terminal with a state table, Net, door — pasted in one tap
      h('button', {type: 'button', class: 'linklike', onclick: async () => {
        try { area.value = await (await fetch(DEVICE_EXAMPLE)).text(); check(); } catch { out.textContent = t('imp.example-failed'); }
      }}, t('imp.example-device'))),
    file, area, out,
    h('div', {class: 'actions'}, save, h('button', {type: 'button', class: 'button', onclick: () => dialog.close()}, t('imp.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  // from the scenario catalog (owner 2026-12-30): the file already fetched — the same check and save as a pasted one
  if (text) { area.value = text; if (from) out.before(h('p', {class: 'muted'}, t('cat.from', from))); check(); }
  return dialog;
}

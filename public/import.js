// «Загрузить сценарий» (owner 2026-11-21): a scenario written by the scenario department (JSON of format v2) or —
// once the Node-RED palette exists — a Node-RED export, pasted or picked as a file, checked by the validator and saved
// to the organizer's quests. The cloud saves drafts even with errors: the organizer fixes them (points!) later.
import {h} from './ui/h.js';
import {t, issueText} from './i18n.js';
import {validateQuest, FORMAT} from './quest/format.js';
import {record, errorData} from './diagnostics.js';

/** Text → {kind: 'quest' | 'node-red' | 'unknown' | 'broken', data, error}. */
export function readScenario(text) {
  let data;
  try { data = JSON.parse(String(text ?? '').trim()); } catch (error) { return {kind: 'broken', error: String(error.message || error)}; }
  if (Array.isArray(data) && data.some(n => n && typeof n === 'object' && typeof n.type === 'string' && 'id' in n)) return {kind: 'node-red', data};
  if (data && typeof data === 'object' && data.format === FORMAT) {
    // Hand-written files may omit a task's revision (fresh import = 1) and show (default: text only).
    if (Array.isArray(data.nodes)) for (const n of data.nodes) if (n?.type === 'task') { if (n.revision === undefined) n.revision = 1; if (n.show === undefined) n.show = {mode: 'text'}; }
    return {kind: 'quest', data};
  }
  return {kind: 'unknown', data};
}

export function openImport({cloud, onSaved}) {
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
    if (r.kind === 'node-red') { out.append(h('p', {class: 'imp-bad'}, t('imp.node-red-soon'))); return; }
    if (r.kind !== 'quest') { out.append(h('p', {class: 'imp-bad'}, t('imp.unknown'))); return; }
    const q = r.data;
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
      if (existing && !confirm(t('imp.overwrite', existing.title || current.id))) { save.disabled = false; return; }
      await cloud.saveQuest({...current, status: 'draft'});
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
    file, area, out,
    h('div', {class: 'actions'}, save, h('button', {type: 'button', class: 'button', onclick: () => dialog.close()}, t('imp.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

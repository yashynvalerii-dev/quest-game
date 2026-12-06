// K5 — the library in the «Логика» tab (owner «да» 2026-11-30): «Сохранить в библиотеку» / «Выгрузить в файл» on a
// function block, a toolbox category «Библиотека» with the recipes by universe, «Загрузить рецепт из файла».
// A recipe goes into the quest as a copy; a newer version is offered as «Обновить». The cloud part is optional:
// the demo editor without sign-in works with files only. Texts: public/locales/ru.js ('lib.*').
import {h} from '../ui/h.js';
import {migrateSlots} from './blocks.js';
import {t} from '../i18n.js';
import {makeRecipe, fromFile, toFile, installPlan, blockForQuest, updateInWorkspace, byUniverse, origin, UNIVERSES, RECIPE_LIMITS} from './recipes.js';

export const LIBRARY_CATEGORY = 'QG_LIBRARY';
const hooks = new WeakMap(); // workspace → its library handlers (the context menu is registered once for all)

/**
 * ws — the Blockly workspace, host — an element for dialogs and messages, library — {list(), save(recipe)} or null,
 * onInserted() — after a recipe was put in or updated (the quest changed).
 */
export function attachLibrary(B, ws, {host, library = null, onInserted = () => {}}) {
  let recipes = [];
  let loading = Boolean(library);
  const say = text => {
    host.querySelector('.lib-toast')?.remove();
    const el = h('div', {class: 'lib-toast', role: 'status'}, text);
    host.append(el);
    setTimeout(() => el.remove(), 6000);
  };
  const refresh = () => { try { ws.getToolbox()?.refreshSelection(); } catch { /* the flyout is closed */ } };
  async function reload() {
    if (!library) return;
    try { recipes = await library.list(); } catch { say(t('lib.load-error')); }
    loading = false;
    refresh();
  }
  reload();

  const defs = () => ws.getTopBlocks(false).filter(b => /^procedures_def/.test(b.type)).map(b => ({name: b.getFieldValue('NAME'), data: b.data, block: b}));

  function insert(recipe) {
    const plan = installPlan(defs(), recipe);
    if (plan === 'same') { const d = defs().find(x => origin(x.data)?.recipe === recipe.id); d?.block.select(); if (d) ws.centerOnBlock(d.block.id); say(t('lib.same', recipe.title)); return; }
    if (plan === 'clash') { say(t('lib.clash', recipe.name)); return; }
    if (plan === 'update') {
      const next = updateInWorkspace(B.serialization.workspaces.save(ws), recipe);
      if (next) { ws.clear(); B.serialization.workspaces.load(migrateSlots(structuredClone(next)), ws); say(t('lib.updated', recipe.title, recipe.version)); onInserted(); }
      return;
    }
    const m = ws.getMetrics();
    const b = B.serialization.blocks.append(migrateSlots({blocks: {blocks: [blockForQuest(recipe, {x: m.viewLeft + 60, y: m.viewTop + 60})]}}).blocks.blocks[0], ws);
    b.select();
    say(t('lib.inserted', recipe.title));
    onInserted();
  }

  function download(recipe) {
    const url = URL.createObjectURL(new Blob([toFile(recipe)], {type: 'application/json'}));
    const a = h('a', {href: url, download: `${recipe.id}.json`});
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function pickFile() {
    const input = h('input', {type: 'file', accept: '.json,application/json', hidden: true});
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      let r;
      try { r = fromFile(await file.text()); } catch (e) { say(t('lib.file-bad', e.code || e.message)); return; }
      if (library) {
        try { await library.save(r); recipes = [...recipes.filter(x => x.id !== r.id), r]; say(t('lib.file-saved', r.title)); }
        catch { say(t('lib.save-error')); }
      } else recipes = [...recipes.filter(x => x.id !== r.id), r];
      refresh();
      insert(r);
    });
    host.append(input);
    input.click();
  }

  function saveDialog(block) {
    const json = B.serialization.blocks.save(block, {addCoordinates: false});
    const was = origin(block.data);
    const prev = was && recipes.find(r => r.id === was.recipe);
    const form = {title: prev?.title || block.getFieldValue('NAME'), icon: prev?.icon || '🧩', universe: prev?.universe || 'common', text: prev?.text || ''};
    const close = () => box.remove();
    const done = async toCloud => {
      let recipe;
      try {
        recipe = makeRecipe(json, {...form, id: prev?.id, version: prev ? Math.max(prev.version, was?.version || 0) + 1 : 1});
      } catch { say(t('lib.not-function')); close(); return; }
      if (toCloud) {
        try { await library.save(recipe); recipes = [...recipes.filter(r => r.id !== recipe.id), recipe]; }
        catch { say(t('lib.save-error')); return; }
      }
      block.data = JSON.stringify({recipe: recipe.id, version: recipe.version}); // this copy is now that version
      onInserted();
      close();
      if (toCloud) say(t('lib.saved', recipe.title, recipe.version)); else download(recipe);
      refresh();
    };
    const box = h('div', {class: 'lib-dialog', role: 'dialog', 'aria-label': t('lib.save')},
      h('h3', {}, prev ? t('lib.save-new-version', prev.title, prev.version + 1) : t('lib.save')),
      h('label', {}, t('lib.title'), h('input', {value: form.title, maxlength: String(RECIPE_LIMITS.title), oninput: e => { form.title = e.target.value; }})),
      h('label', {}, t('lib.icon'), h('input', {value: form.icon, maxlength: '8', oninput: e => { form.icon = e.target.value.trim() || '🧩'; }})),
      h('label', {}, t('lib.universe'), h('select', {onchange: e => { form.universe = e.target.value; }},
        UNIVERSES.map(u => h('option', {value: u, selected: u === form.universe}, t(`lib.u.${u}`))))),
      h('label', {}, t('lib.text'), h('textarea', {rows: 3, maxlength: String(RECIPE_LIMITS.text), oninput: e => { form.text = e.target.value; }}, form.text)),
      h('small', {}, t('lib.params', (json.extraState?.params || []).map(p => p.name).join(', ') || '—')),
      h('div', {class: 'actions'},
        library ? h('button', {type: 'button', class: 'button primary', onclick: () => done(true)}, t('lib.to-cloud')) : null,
        h('button', {type: 'button', class: library ? 'button' : 'button primary', onclick: () => done(false)}, t('lib.to-file')),
        h('button', {type: 'button', class: 'button', onclick: close}, t('lib.cancel'))));
    host.append(box);
  }

  hooks.set(ws, {saveDialog, download: block => {
    const was = origin(block.data);
    try { download(makeRecipe(B.serialization.blocks.save(block, {addCoordinates: false}), {title: block.getFieldValue('NAME'), id: was?.recipe, version: was?.version || 1})); }
    catch { say(t('lib.not-function')); }
  }});
  registerMenu(B);

  ws.registerButtonCallback('qg-lib-file', () => pickFile());
  ws.registerToolboxCategoryCallback(LIBRARY_CATEGORY, () => {
    const out = [{kind: 'button', text: t('lib.from-file'), callbackKey: 'qg-lib-file'},
      {kind: 'label', text: t(library ? 'lib.how' : 'lib.how-demo')}];
    if (loading) out.push({kind: 'label', text: t('lib.loading')});
    const here = defs();
    for (const g of byUniverse(recipes)) {
      out.push({kind: 'label', text: `— ${t(`lib.u.${g.universe}`)} —`});
      for (const r of g.recipes) {
        const key = `qg-lib-${r.id}`;
        ws.registerButtonCallback(key, () => insert(r));
        const plan = installPlan(here, r);
        const text = `${plan === 'update' ? '⟳ ' : plan === 'same' ? '✓ ' : ''}${r.icon} ${r.title}${r.params.length ? ` (${r.params.join(', ')})` : ''}`;
        out.push({kind: 'button', text, callbackKey: key});
      }
    }
    if (!loading && !recipes.length) out.push({kind: 'label', text: t('lib.empty')});
    return out;
  });
  return {reload, insert, recipes: () => recipes};
}

function registerMenu(B) {
  const reg = B.ContextMenuRegistry.registry;
  const isDef = scope => /^procedures_def/.test(scope.block?.type || '');
  if (!reg.getItem('qg-lib-save')) {
    reg.register({id: 'qg-lib-save', scopeType: B.ContextMenuRegistry.ScopeType.BLOCK, weight: 200,
      displayText: () => t('lib.menu-save'),
      preconditionFn: scope => (isDef(scope) && hooks.has(scope.block.workspace) ? 'enabled' : 'hidden'),
      callback: scope => hooks.get(scope.block.workspace)?.saveDialog(scope.block)});
  }
  if (!reg.getItem('qg-lib-file')) {
    reg.register({id: 'qg-lib-file', scopeType: B.ContextMenuRegistry.ScopeType.BLOCK, weight: 201,
      displayText: () => t('lib.menu-file'),
      preconditionFn: scope => (isDef(scope) && hooks.has(scope.block.workspace) ? 'enabled' : 'hidden'),
      callback: scope => hooks.get(scope.block.workspace)?.download(scope.block)});
  }
}

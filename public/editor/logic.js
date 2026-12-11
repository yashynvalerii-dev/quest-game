// The «Логика» tab of the quest studio (owner «да» 2026-11-29: one environment — objects in forms on the map,
// behaviour in event blocks, as Wherigo builders and GDevelop do). A Blockly workspace bound to one quest: its
// dropdowns read the quest's steps and variables live; every change gives quest.script = {code, blocks}.
import {t} from '../i18n.js';
import {attachLibrary} from './library.js';
import {workspaceStacks} from './snapshot.js';
import {defineGameBlocks, migrateSlots, toolbox, stepChoices, varChoices, itemChoices, classChoices, zoneChoices, miniChoices, charChoices, actChoices, hudChoices, EVENT_BLOCKS} from './blocks.js';

/**
 * container — the tab's element; blockly — {Blockly, js} (loadBlockly()); getQuest() — the quest now;
 * onChange(script) — after every real edit; onSelectStep(id) — a block with a step was selected.
 */
export function mountLogic(container, {Blockly: B, js, getQuest, onChange, onSelectStep = () => {}, media, library = null}) {
  defineGameBlocks(B, js, {steps: () => stepChoices(getQuest()), vars: () => varChoices(getQuest()), items: () => itemChoices(getQuest()), classes: () => classChoices(getQuest()), zones: () => zoneChoices(getQuest()), minis: () => miniChoices(getQuest()), chars: () => charChoices(getQuest()), acts: () => actChoices(getQuest()), hud: () => hudChoices(getQuest())});
  const ws = B.inject(container, {toolbox: toolbox(), media, trashcan: true, scrollbars: true,
    zoom: {controls: true, wheel: true, startScale: 0.9}, grid: {spacing: 24, length: 2, colour: '#e3e7e1', snap: true}});
  const saved = getQuest().script?.blocks;
  if (saved) B.serialization.workspaces.load(migrateSlots(structuredClone(saved)), ws);
  let loading = true;
  setTimeout(() => { loading = false; }, 0);
  const code = () => js.workspaceToCode(ws);
  // K5: recipes — save a function to the library / a file, put a recipe's copy into the quest
  attachLibrary(B, ws, {host: container, library, onInserted: () => onChange({code: code(), blocks: B.serialization.workspaces.save(ws)})});
  ws.addChangeListener(e => {
    if (e.type === B.Events.SELECTED && e.newElementId) {
      const b = ws.getBlockById(e.newElementId);
      if (b?.getField('STEP')) onSelectStep(b.getFieldValue('STEP'));
    }
    if (!e.isUiEvent && !loading) onChange({code: code(), blocks: B.serialization.workspaces.save(ws)});
  });
  return {
    code,
    /** What only the blocks show: blocks outside events, empty dropdowns (analyze.js findings). */
    findings() {
      const out = [];
      const loose = ws.getTopBlocks(false).filter(b => !EVENT_BLOCKS[b.type] && !/^procedures_def/.test(b.type) && b.type !== 'qg_pure' && !b.isShadow());
      if (loose.length) out.push({level: 'warning', kind: 'logic', code: 'an.loose', params: {n: loose.length}});
      for (const b of ws.getAllBlocks(false)) {
        const block = t(`blk.${b.type}`);
        if (b.getField('STEP') && !b.getFieldValue('STEP')) out.push({level: 'error', kind: 'build', code: 'an.block-no-step', params: {block}});
        if (b.getField('VAR') && !b.getFieldValue('VAR')) out.push({level: 'error', kind: 'build', code: 'an.block-no-var', params: {block}});
        if (b.getField('ITEM') && !b.getFieldValue('ITEM')) out.push({level: 'error', kind: 'build', code: 'an.block-no-item', params: {block}});
      }
      return out;
    },
    /** Show the blocks that use this step (the object selected in the tree or on the map). */
    showStep(id) {
      const users = ws.getAllBlocks(false).filter(b => b.getField('STEP') && b.getFieldValue('STEP') === id);
      if (users[0]) { users[0].select(); ws.centerOnBlock(users[0].id); }
      return users.length;
    },
    /** Add «когда выполнено [step]» to the visible part of the workspace. */
    addDoneEvent(id) {
      const b = ws.newBlock('qg_on_done');
      b.setFieldValue(id, 'STEP'); b.initSvg(); b.render();
      const m = ws.getMetrics(); b.moveBy(m.viewLeft + 40, m.viewTop + 40); b.select();
    },
    resize() { B.svgResize(ws); },
    /** The block stacks as text, for «Скопировать для сценариста» (public/editor/snapshot.js). */
    stacks() { return workspaceStacks(B, ws, b => Boolean(EVENT_BLOCKS[b.type]) || /^procedures_def/.test(b.type) || b.type === 'qg_pure'); },
    dispose() { ws.dispose(); },
  };
}

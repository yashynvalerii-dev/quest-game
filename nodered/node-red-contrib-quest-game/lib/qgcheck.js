// «Проверить квест» inside Node-RED (owner 2026-11-28): the same conversion and validator as «Загрузить сценарий» in
// Quest Game (exact copies in ./quest, checked by the tests), run on the editor's current scheme, one quest per tab.
// Every problem carries the Node-RED block id, so the editor can mark the block. Pure; tested.
import {nodeRedToQuest} from './quest/nodered.js';
import {validateQuest} from './quest/format.js';
import {issueText} from './i18n.js';

/**
 * nodes: the editor's scheme (RED.nodes.createCompleteNodeSet()). → {quests: [{tab, title, ok, errors, warnings,
 * problems: [{level, nrId, where, text}]}]}
 */
export function checkScheme(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  const tabName = new Map(list.filter(n => n.type === 'tab').map(n => [n.id, n.label || '']));
  const heads = list.filter(n => n.type === 'qg-quest' && !n.d);
  const tabs = [...new Set(heads.map(h => h.z))];
  const quests = [];
  for (const tab of tabs) {
    const onTab = list.filter(n => n.z === tab);
    const r = nodeRedToQuest(onTab);
    const head = onTab.find(n => n.type === 'qg-quest');
    const problems = r.problems.map(p => ({level: p.level, nrId: p.nrId || head?.id, where: p.node || '', text: issueText(p)}));
    if (r.quest && !r.problems.some(p => p.level === 'error')) {
      const titleOf = id => r.quest.nodes.find(n => n.id === id)?.title || id;
      for (const i of validateQuest(r.quest).issues) {
        problems.push({level: i.level, nrId: (i.node && r.ids[i.node]) || head?.id, where: i.node ? titleOf(i.node) : '', text: issueText(i)});
      }
    }
    const errors = problems.filter(p => p.level === 'error').length;
    quests.push({tab, title: head?.title || head?.qid || tabName.get(tab) || '', ok: errors === 0, errors,
      warnings: problems.length - errors, problems});
  }
  return {quests};
}

/** Errors per block: {nrId: ['text', …]} — what the editor shows as a red triangle on the block. */
export function errorsByBlock(result) {
  const out = {};
  for (const q of result.quests) {
    for (const p of q.problems) if (p.level === 'error' && p.nrId) (out[p.nrId] ||= []).push(p.text);
  }
  return out;
}

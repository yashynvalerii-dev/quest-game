import {storyText} from '../engine/game.js';
// An engine note in words — one wording for the lab journal and the field report (D-051). Moved from lab.js.
import {t, hasKey} from '../i18n.js';
import {nodeOf} from '../engine/v2.js';

// an instance shows its own title or its class's, and answers its class's buttons (item classes, 2026-12-06)
export function itemOf(quest, id) {
  const it = (quest.items || []).find(x => x.id === id);
  if (!it?.of) return it;
  const c = (quest.items || []).find(x => x.id === it.of) || {};
  return {...c, ...it, title: it.title || c.title};
}

/** A note's subject in words: a step, an item, a zone, a character, a question, a timer, «object: command». */
export function nameOf(quest, id, st = null) {
  const zoneName = z => (z ? st?.zones?.[z.id]?.title ?? z.title : null); // zoneTitle() — the name the player sees
  if (id == null) return '';
  const s = String(id);
  if (s.includes('>')) {
    const [o, c] = s.split('>');
    const zone = (quest.zones || []).find(x => x.id === o);
    const obj = (quest.characters || []).find(x => x.id === o) || itemOf(quest, o) || zone;
    return `${(obj === zone ? zoneName(zone) : obj?.title) || o}: ${obj?.commands?.find(x => x.id === c)?.title || (c === 'take' ? t('play.take') : c)}`;
  }
  const copy = s.match(/^(.+)#(\d+)$/); // a copy of an item: «Аптечка #3»
  if (copy) return `${itemOf(quest, copy[1])?.title || copy[1]} #${copy[2]}`;
  return (nodeOf(quest, s)?.title ? storyText(quest, st || {}, nodeOf(quest, s).title) : '') || itemOf(quest, s)?.title || zoneName((quest.zones || []).find(x => x.id === s))
    || (quest.activities || []).find(x => x.id === s)?.title
    || (quest.characters || []).find(x => x.id === s)?.title || s;
}

/** The words of a note for a journal, or null for a note that is not worth a line (a press outside a zone…). */
export function noteWords(quest, st, n) {
  if (n.type === 'refused' && ['not-inside', 'finished'].includes(n.reason)) return null;
  const last = n.type === 'message' ? [...(st?.diary || [])].reverse().find(d => d.kind === 'message')?.text ?? '' : '';
  const value = n.value === undefined || n.value === null ? '' : typeof n.value === 'string' ? nameOf(quest, n.value) : String(n.value);
  const said = n.type === 'activity-ended' && hasKey(`play.act.state.${n.value}`) ? t(`play.act.state.${n.value}`) : value;
  if (n.type === 'answered' && n.value === 'left') return t('lab.note.ask-left', {id: n.node ?? ''}); // D-077
  // D-079 / D-078: the hand, a grey button pressed, the look of a mini-game — what a playtest checks
  if (n.type === 'relocated') return t('lab.note.relocated', {title: nameOf(quest, n.node, st), value: t(n.value === 'danger' ? 'lab.note.relocated.danger' : n.value === 'closed' ? 'lab.note.relocated.closed' : 'lab.note.relocated.other')});
  if (n.type === 'hand') return t(n.value ? 'lab.note.hand-take' : n.lost ? 'lab.note.hand-lost' : 'lab.note.hand-put', {title: nameOf(quest, n.node, st)});
  if (n.type === 'refused' && n.reason === 'command-off') return t('lab.note.command-off', {title: n.title ?? n.node, why: n.why || t('play.cmd.off')});
  if (n.type === 'minigame-started' && n.look) {
    const c = n.look.colours ? Object.entries(n.look.colours).map(([k, v]) => `${k} ${v}`).join(', ') : '';
    return t('lab.note.minigame-look', {id: n.node ?? '', title: n.look.title || t(`mini.${n.look.kind}`), params: n.look.params || '', colours: c ? ` · ${c}` : ''});
  }
  return t(`lab.note.${n.type}`, {title: nameOf(quest, n.node, st), id: n.node ?? '', value: n.type === 'command' && value ? ` → ${value}` : said, text: last,
    points: n.points ?? '', reason: n.reason ?? '', kind: n.kind ?? '', attempts: n.attempts ?? '', cost: n.cost ?? '',
    message: `${n.message ?? ''}${n.type === 'script-error' && hasKey(`lab.why.${n.reason}`) ? ` — ${t(`lab.why.${n.reason}`)}` : ''}`});
}

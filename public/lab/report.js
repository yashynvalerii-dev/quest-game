// Lab run report (owner 2026-11-19: "you must see the results of test runs"; 2026-12-05: the scenarist sees every
// detail — the journal in words, each virtual player's whole state, the script, the builds). No coordinates and no
// account data: where a player is, is told by places («у задания X», «в зоне Y»). Pure; tests/lab-report.test.mjs.
import {storyText, viewOf} from '../engine/game.js';
import {nodeOf} from '../engine/v2.js';

export const REPORT_VERSION = 2;
const JOURNAL_MAX = 500;
const DIARY_MAX = 40;
export const BUILDS_MAX = 10;

const ACT_STATE = {idle: 'не начата', running: 'идёт', done: 'выполнена', failed: 'провалена'};
const ACT_REASON = {finish: 'финал', block: 'кубик', timeout: 'время вышло'};
const mmss = ms => (Number.isFinite(ms) ? `${Math.floor(Math.max(0, ms) / 60000)}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}` : '—');

/** The last «▶ Играть» reports of a quest, newest first, at most 10 (the tracker must not lose one). */

export function withBuild(builds, build) {
  if (!build?.at) return Array.isArray(builds) ? builds.slice(0, BUILDS_MAX) : [];
  return [build, ...(Array.isArray(builds) ? builds : []).filter(b => b?.at !== build.at)].slice(0, BUILDS_MAX);
}

export function buildLabReport({quest, players, log, gpsMode, speed, now, tests = null, build = null, builds = [], version = ''}) {
  const title = (id, s = null) => { const n = nodeOf(quest, id); return (n?.title ? storyText(quest, s || {}, n.title) : '') || (n?.type === 'finish' ? n.text : '') || id; }; // {zone:…} resolved, as on the phone
  const named = (list, id) => (quest[list] || []).find(x => x.id === id)?.title || id;
  const names = new Map(players.map(p => [p.id, p.name]));
  return {
    v: REPORT_VERSION, at: new Date(now).toISOString(), questId: quest.id, title: quest.title || '', version,
    rev: quest.nodes.map(n => `${n.id}:${n.revision ?? 1}`).join(','), gpsMode, speed, tests,
    build, builds: withBuild(builds, build), // «▶ Играть» of this quest (debug tracker)
    script: quest.script?.code || '',
    players: players.map(p => {
      const st = p.state;
      const v = viewOf(quest, st);
      const at = now;
      return {
        name: p.name, online: p.online, queued: p.outbox?.items?.length || 0, run: p.state?.run || null,
        walkedM: Math.round(p.stats?.walkedM || 0), teleports: p.stats?.teleports || 0, blocked: p.stats?.blocked || 0,
        started: st.startedAt ? new Date(st.startedAt).toISOString() : null,
        finished: st.finished ? {node: st.finished.node, title: st.finished.node ? title(st.finished.node, st) : (quest.activities || []).find(a => a.id === st.finished.activity)?.title || st.finished.activity, minutes: Math.round((st.finished.at - st.startedAt) / 6000) / 10} : null,
        activities: (v.activities || []).map(a => ({id: a.id, title: a.title, state: a.state, points: a.points, runs: a.runs,
          minutes: a.since ? Math.round(((a.state === 'running' ? now : a.at) - a.since) / 6000) / 10 : null,
          ...(a.until && a.state === 'running' ? {leftSec: Math.max(0, Math.round((a.until - now) / 1000))} : {}), ...(a.best ? {best: a.best} : {})})),
        // 2г-1: the protocol of every activity — each run with its end reason, check points (time from the run's start,
        // order), missed steps of the activity, the score lines with their reasons
        protocol: (v.activities || []).filter(a => a.runs).map(a => {
          const own = quest.nodes.filter(n => n.activity === a.id && n.type === 'task').map(n => n.id);
          const runs = [...a.history, ...(a.state === 'running' ? [{n: a.runs, since: a.since, at: null, state: 'running', reason: null, points: a.points, kp: a.kp, log: a.log}] : [])];
          return {id: a.id, title: a.title, runs: runs.map(r => ({n: r.n, state: r.state, reason: r.reason, time: mmss((r.at ?? now) - r.since), points: r.points,
            kp: r.kp.map((k, i) => ({order: i + 1, step: k.step, title: title(k.step, st), time: mmss(k.at - r.since), points: k.points, checks: k.checks})),
            missed: own.filter(id => !r.kp.some(k => k.step === id)).map(id => title(id, st)),
            log: r.log.map(l => ({time: mmss(l.at - r.since), n: l.n, why: l.why}))}))};
        }),
        fog: st.fog?.on || Object.keys(st.fog?.cells || {}).length ? {on: Boolean(st.fog.on), cells: Object.keys(st.fog.cells).length,
          explored: Object.values(st.fog.cells).filter(r => r === 3).length} : null,
        ended: st.ended ? {text: st.ended.text, minutes: st.startedAt ? Math.round((st.ended.at - st.startedAt) / 6000) / 10 : null} : null,
        points: v.points, vars: st.vars, mem: st.mem ?? {},
        bag: (v.bag || []).map(i => ({id: i.id, title: i.title, icon: i.icon, ...(i.text ? {text: i.text} : {}), ...(i.template ? {template: i.template} : {}), props: st.items?.[i.id]?.props ?? i.props ?? {}})),
        items: Object.fromEntries(Object.entries(st.items || {}).map(([id, it]) => [id, it.at])),
        now: v.items.map(i => i.title || i.id),
        at: [...Object.entries(st.active || {}).filter(([, a]) => a.inside).map(([id]) => `у задания «${title(id, st)}»`),
          ...Object.entries(st.zones || {}).filter(([, z]) => z.inside).map(([id]) => `в зоне «${st.zones?.[id]?.title ?? named('zones', id)}»`),
          ...Object.entries(st.chars || {}).filter(([, c]) => c.inside).map(([id]) => `рядом с «${named('characters', id)}»`)],
        zones: Object.entries(st.zones || {}).filter(([, z]) => z.inside).map(([id]) => id),
        timers: Object.fromEntries(Object.entries(st.timers || {}).map(([k, due]) => [k, Math.max(0, Math.ceil((due - at) / 1000))])),
        asks: (v.asks || []).map(a => ({id: a.id, text: a.text, options: a.options})),
        near: (v.near || []).map(o => ({id: o.id, kind: o.kind, commands: o.commands.map(c => c.id)})),
        chars: Object.fromEntries((quest.characters || []).map(c => [c.id, {shown: st.chars?.[c.id]?.shown ?? (c.visible !== false), moved: Boolean(st.chars?.[c.id]?.place)}])),
        commandsOff: Object.entries(st.cmds || {}).filter(([, on]) => on === false).map(([k]) => k),
        // the properties of zones, characters, activities as they are now (QA 2026-12-11: npc1.reputation was not seen)
        props: objectProps(quest, st),
        done: Object.entries(st.done).map(([id, d]) => ({id, title: title(id, st), minutes: Math.round((d.ms || 0) / 6000) / 10, points: d.points ?? null, failed: Boolean(d.failed)})),
        waiting: Object.keys(st.waiting).map(title),
        wrong: Object.values(st.active).reduce((s, a) => s + (a.attempts || 0), 0),
        diary: st.diary.slice(-DIARY_MAX).map(d => ({kind: d.kind, text: d.kind === 'points' ? `${d.points > 0 ? '+' : ''}${d.points}`
          : d.kind === 'item' ? `${d.got === false ? 'больше нет' : 'получил'} «${d.text}»`
          : `${d.text || (d.node ? title(d.node, st) : '')}${d.insight ? ` · ${d.insight.title || '💡'} ${d.insight.text}` : ''}`})),
      };
    }),
    // Times in the organizer's zone (Erfurt), as in the lab journal.
    journal: log.slice(-JOURNAL_MAX).map(e => ({t: new Date(e.at).toLocaleTimeString('ru-RU', {timeZone: 'Europe/Berlin'}), who: names.get(e.player) || '', kind: e.kind, text: e.text})),
  };
}

const show = v => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** The whole report as Markdown — for the scenarist's link, the download and the clipboard. */
export function reportMarkdown(r) {
  const out = [`# Лаборатория: ${r.title || r.questId} (${r.questId})`, '',
    `Снимок ${r.at} · сайт ${r.version || '?'} · GPS «${r.gpsMode}» · скорость ×${r.speed} · отчёт v${r.v}`, ''];
  if (r.builds?.length) {
    out.push('## Сборки «▶ Играть» (новые сверху)', '');
    for (const b of r.builds) out.push(`### ${b.at} · ${b.version || ''}`, '', b.markdown ? b.markdown.replace(/```js[\s\S]*?```/g, '').trim() : (b.findings || []).map(f => `- ${f.text}`).join('\n') || 'без замечаний', '');
  }
  for (const p of r.players) out.push(...playerMarkdown(p));
  out.push('## Журнал лаборатории', '', ...(r.journal.length ? r.journal.map(j => `- ${j.t} ${j.who ? `[${j.who}] ` : ''}${j.text}`) : ['- пусто']), '');
  if (r.tests) out.push('## Тест-файлы', '', '```json', JSON.stringify(r.tests, null, 1), '```', '');
  out.push('## Код сценария', '', '```js', r.script || '', '```', '');
  return out.join('\n');
}

/** One player's state in lines — the lab report and the field report (D-051) show it the same way. */
export function playerMarkdown(p, {field = false} = {}) {
  const out = [];
  {
    out.push(`## Игрок «${p.name}»${p.online ? '' : ' (без связи)'}`, '',
      `- Прохождение: ${p.run ? `${p.run} (случайность — на прохождение)` : 'случайность — на игрока (одна и та же раскладка)'}`,
      `- Старт: ${show(p.started)}; первый финал «выполнена»: ${p.finished ? `${p.finished.title} за ${p.finished.minutes} мин` : '—'}; игра окончена: ${p.ended ? `«${p.ended.text}» на ${p.ended.minutes} мин` : 'нет (мир идёт)'}; баллы: ${show(p.points)}`,
      `- Активности: ${p.activities?.length ? p.activities.map(a => `${a.title} (${a.id}): ${ACT_STATE[a.state] || a.state}${a.minutes !== null ? `, ${a.minutes} мин` : ''}${a.points ? `, баллы ${a.points}` : ''}${a.runs > 1 ? `, заход ${a.runs}` : ''}${a.leftSec !== undefined ? `, осталось ${a.leftSec} с` : ''}`).join('; ') : '—'}`,
      ...(p.protocol || []).flatMap(a => a.runs.map(r => `- Протокол «${a.title}» (${a.id}), заход ${r.n}: ${ACT_STATE[r.state] || r.state}${r.reason ? ` (${ACT_REASON[r.reason] || r.reason})` : ''}, время ${r.time}, баллы ${r.points}; КП: ${r.kp.length ? r.kp.map(k => `${k.order}. ${k.title} ${k.time}${k.points ? ` +${k.points}` : ''}${k.checks?.length ? ` [${k.checks.join(', ')}]` : ''}`).join('; ') : '—'}; пропущено: ${r.missed.length ? r.missed.join(', ') : '—'}; баллы по причинам: ${r.log.length ? r.log.map(l => `${l.time} ${l.n > 0 ? '+' : ''}${l.n} ${l.why}`).join('; ') : '—'}`)),
      `- Где: ${p.at.length ? p.at.join(', ') : 'нигде (не на месте задания, вне зон)'}`,
      `- Сейчас: ${p.now.length ? p.now.join(', ') : '—'}; ждёт: ${p.waiting.length ? p.waiting.join(', ') : '—'}`,
      `- Переменные: ${Object.keys(p.vars || {}).length ? Object.entries(p.vars).map(([k, v]) => `${k} = ${show(v)}`).join('; ') : '—'}`,
      `- Переменные кода: ${Object.keys(p.mem || {}).length ? Object.entries(p.mem).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join('; ').slice(0, 1500) : '—'}`,
      `- Рюкзак: ${p.bag.length ? p.bag.map(i => `${i.icon || ''}${i.title} (${i.id}${i.template ? ` ← ${i.template}` : ''})${i.text ? ` «${i.text}»` : ''}${Object.keys(i.props).length ? ` ${JSON.stringify(i.props)}` : ''}`).join('; ') : 'пусто'}`,
      `- Предметы где: ${Object.keys(p.items || {}).length ? Object.entries(p.items).map(([k, v]) => `${k}: ${v}`).join('; ') : '—'}`,
      `- Таймеры (осталось, с): ${Object.keys(p.timers).length ? Object.entries(p.timers).map(([k, v]) => `${k}: ${v}`).join('; ') : '—'}`,
      `- Открытые вопросы: ${p.asks.length ? p.asks.map(a => `${a.id} «${a.text}» [${a.options.join(' | ')}]`).join('; ') : '—'}`,
      `- Рядом с кнопками: ${p.near.length ? p.near.map(o => `${o.id} [${o.commands.join(', ')}]`).join('; ') : '—'}`,
      `- Свойства объектов: ${Object.keys(p.props || {}).length ? Object.entries(p.props).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join('; ') : '—'}`,
      `- Персонажи: ${Object.keys(p.chars).length ? Object.entries(p.chars).map(([k, c]) => `${k}: ${c.shown ? 'виден' : 'скрыт'}${c.moved ? ', перемещён' : ''}`).join('; ') : '—'}${p.commandsOff.length ? `; выключены команды: ${p.commandsOff.join(', ')}` : ''}`,
      `- Выполнено: ${p.done.length ? p.done.map(d => `${d.title}${d.failed ? ' (не справился)' : ''} ${d.minutes} мин${d.points !== null ? `, ${d.points} б.` : ''}`).join('; ') : '—'}`,
      // the field report has its own track distance: the lab's walked metres and teleports mean nothing there
      field ? `- Неверных ответов: ${p.wrong}` : `- Неверных ответов: ${p.wrong}; прошёл ${p.walkedM} м, переносов ${p.teleports}, очередь без связи ${p.queued}`, '',
      'Дневник игрока (последние записи):', '', ...(p.diary.length ? p.diary.map(d => `- ${d.kind}: ${d.text}`) : ['- пусто']), '');
  }
  return out;
}

/** Zones, characters and activities with properties: what the scenario set (setProp), else what the quest declares. */
export function objectProps(quest, st) {
  const out = {};
  for (const list of [quest.zones, quest.characters, quest.activities]) {
    for (const o of list || []) {
      const v = st.oprops?.[o.id] ?? o.props;
      if (v && Object.keys(v).length) out[o.id] = v;
    }
  }
  return out;
}

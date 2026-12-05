// Lab run report (owner 2026-11-19: "you must see the results of test runs"; 2026-12-05: the scenarist sees every
// detail — the journal in words, each virtual player's whole state, the script, the builds). No coordinates and no
// account data: where a player is, is told by places («у задания X», «в зоне Y»). Pure; tests/lab-report.test.mjs.
import {viewOf} from '../engine/game.js';
import {nodeOf} from '../engine/v2.js';

export const REPORT_VERSION = 2;
const JOURNAL_MAX = 500;
const DIARY_MAX = 40;
export const BUILDS_MAX = 10;

/** The last «▶ Играть» reports of a quest, newest first, at most 10 (the tracker must not lose one). */
const ACT_STATE = {idle: 'не начата', running: 'идёт', done: 'выполнена', failed: 'провалена'};

export function withBuild(builds, build) {
  if (!build?.at) return Array.isArray(builds) ? builds.slice(0, BUILDS_MAX) : [];
  return [build, ...(Array.isArray(builds) ? builds : []).filter(b => b?.at !== build.at)].slice(0, BUILDS_MAX);
}

export function buildLabReport({quest, players, log, gpsMode, speed, now, tests = null, build = null, builds = [], version = ''}) {
  const title = id => { const n = nodeOf(quest, id); return n?.title || (n?.type === 'finish' ? n.text : '') || id; };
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
        name: p.name, online: p.online, queued: p.outbox?.items?.length || 0,
        walkedM: Math.round(p.stats?.walkedM || 0), teleports: p.stats?.teleports || 0, blocked: p.stats?.blocked || 0,
        started: st.startedAt ? new Date(st.startedAt).toISOString() : null,
        finished: st.finished ? {node: st.finished.node, title: st.finished.node ? title(st.finished.node) : (quest.activities || []).find(a => a.id === st.finished.activity)?.title || st.finished.activity, minutes: Math.round((st.finished.at - st.startedAt) / 6000) / 10} : null,
        activities: (v.activities || []).map(a => ({id: a.id, title: a.title, state: a.state, points: a.points, runs: a.runs,
          minutes: a.since ? Math.round(((a.state === 'running' ? now : a.at) - a.since) / 6000) / 10 : null,
          ...(a.until && a.state === 'running' ? {leftSec: Math.max(0, Math.round((a.until - now) / 1000))} : {}), ...(a.best ? {best: a.best} : {})})),
        ended: st.ended ? {text: st.ended.text, minutes: st.startedAt ? Math.round((st.ended.at - st.startedAt) / 6000) / 10 : null} : null,
        points: v.points, vars: st.vars,
        bag: (v.bag || []).map(i => ({id: i.id, title: i.title, props: st.items?.[i.id]?.props ?? i.props ?? {}})),
        items: Object.fromEntries(Object.entries(st.items || {}).map(([id, it]) => [id, it.at])),
        now: v.items.map(i => i.title || i.id),
        at: [...Object.entries(st.active || {}).filter(([, a]) => a.inside).map(([id]) => `у задания «${title(id)}»`),
          ...Object.entries(st.zones || {}).filter(([, z]) => z.inside).map(([id]) => `в зоне «${named('zones', id)}»`),
          ...Object.entries(st.chars || {}).filter(([, c]) => c.inside).map(([id]) => `рядом с «${named('characters', id)}»`)],
        zones: Object.entries(st.zones || {}).filter(([, z]) => z.inside).map(([id]) => id),
        timers: Object.fromEntries(Object.entries(st.timers || {}).map(([k, due]) => [k, Math.max(0, Math.ceil((due - at) / 1000))])),
        asks: (v.asks || []).map(a => ({id: a.id, text: a.text, options: a.options})),
        near: (v.near || []).map(o => ({id: o.id, kind: o.kind, commands: o.commands.map(c => c.id)})),
        chars: Object.fromEntries((quest.characters || []).map(c => [c.id, {shown: st.chars?.[c.id]?.shown ?? (c.visible !== false), moved: Boolean(st.chars?.[c.id]?.place)}])),
        commandsOff: Object.entries(st.cmds || {}).filter(([, on]) => on === false).map(([k]) => k),
        done: Object.entries(st.done).map(([id, d]) => ({id, title: title(id), minutes: Math.round((d.ms || 0) / 6000) / 10, points: d.points ?? null, failed: Boolean(d.failed)})),
        waiting: Object.keys(st.waiting).map(title),
        hints: st.diary.filter(d => d.kind === 'hint').length,
        wrong: Object.values(st.active).reduce((s, a) => s + (a.attempts || 0), 0),
        diary: st.diary.slice(-DIARY_MAX).map(d => ({kind: d.kind, text: d.text || (d.node ? title(d.node) : '')})),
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
  for (const p of r.players) {
    out.push(`## Игрок «${p.name}»${p.online ? '' : ' (без связи)'}`, '',
      `- Старт: ${show(p.started)}; первый финал «выполнена»: ${p.finished ? `${p.finished.title} за ${p.finished.minutes} мин` : '—'}; игра окончена: ${p.ended ? `«${p.ended.text}» на ${p.ended.minutes} мин` : 'нет (мир идёт)'}; баллы: ${show(p.points)}`,
      `- Активности: ${p.activities?.length ? p.activities.map(a => `${a.title} (${a.id}): ${ACT_STATE[a.state] || a.state}${a.minutes !== null ? `, ${a.minutes} мин` : ''}${a.points ? `, баллы ${a.points}` : ''}${a.runs > 1 ? `, заход ${a.runs}` : ''}${a.leftSec !== undefined ? `, осталось ${a.leftSec} с` : ''}`).join('; ') : '—'}`,
      `- Где: ${p.at.length ? p.at.join(', ') : 'нигде (не на месте задания, вне зон)'}`,
      `- Сейчас: ${p.now.length ? p.now.join(', ') : '—'}; ждёт: ${p.waiting.length ? p.waiting.join(', ') : '—'}`,
      `- Переменные: ${Object.keys(p.vars || {}).length ? Object.entries(p.vars).map(([k, v]) => `${k} = ${show(v)}`).join('; ') : '—'}`,
      `- Рюкзак: ${p.bag.length ? p.bag.map(i => `${i.title} (${i.id})${Object.keys(i.props).length ? ` ${JSON.stringify(i.props)}` : ''}`).join('; ') : 'пусто'}`,
      `- Предметы где: ${Object.keys(p.items || {}).length ? Object.entries(p.items).map(([k, v]) => `${k}: ${v}`).join('; ') : '—'}`,
      `- Таймеры (осталось, с): ${Object.keys(p.timers).length ? Object.entries(p.timers).map(([k, v]) => `${k}: ${v}`).join('; ') : '—'}`,
      `- Открытые вопросы: ${p.asks.length ? p.asks.map(a => `${a.id} «${a.text}» [${a.options.join(' | ')}]`).join('; ') : '—'}`,
      `- Рядом с кнопками: ${p.near.length ? p.near.map(o => `${o.id} [${o.commands.join(', ')}]`).join('; ') : '—'}`,
      `- Персонажи: ${Object.keys(p.chars).length ? Object.entries(p.chars).map(([k, c]) => `${k}: ${c.shown ? 'виден' : 'скрыт'}${c.moved ? ', перемещён' : ''}`).join('; ') : '—'}${p.commandsOff.length ? `; выключены команды: ${p.commandsOff.join(', ')}` : ''}`,
      `- Выполнено: ${p.done.length ? p.done.map(d => `${d.title}${d.failed ? ' (не справился)' : ''} ${d.minutes} мин${d.points !== null ? `, ${d.points} б.` : ''}`).join('; ') : '—'}`,
      `- Неверных ответов: ${p.wrong}; подсказок: ${p.hints}; прошёл ${p.walkedM} м, переносов ${p.teleports}, очередь без связи ${p.queued}`, '',
      'Дневник игрока (последние записи):', '', ...(p.diary.length ? p.diary.map(d => `- ${d.kind}: ${d.text}`) : ['- пусто']), '');
  }
  out.push('## Журнал лаборатории', '', ...(r.journal.length ? r.journal.map(j => `- ${j.t} ${j.who ? `[${j.who}] ` : ''}${j.text}`) : ['- пусто']), '');
  if (r.tests) out.push('## Тест-файлы', '', '```json', JSON.stringify(r.tests, null, 1), '```', '');
  out.push('## Код сценария', '', '```js', r.script || '', '```', '');
  return out.join('\n');
}

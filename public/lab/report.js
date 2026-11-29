// Lab run report for the developer (owner 2026-11-19: "you must see the results of test runs").
// A summary of every virtual player and the journal — no coordinates, no account data. Pure; tested.
import {viewOf} from '../engine/game.js';
import {nodeOf} from '../engine/v2.js';

export const REPORT_VERSION = 1;
const JOURNAL_MAX = 200;

export function buildLabReport({quest, players, log, gpsMode, speed, now, tests = null, build = null}) {
  const title = id => { const n = nodeOf(quest, id); return n?.title || (n?.type === 'finish' ? n.text : '') || id; };
  const names = new Map(players.map(p => [p.id, p.name]));
  return {
    v: REPORT_VERSION, at: new Date(now).toISOString(), questId: quest.id, title: quest.title || '',
    rev: quest.nodes.map(n => `${n.id}:${n.revision ?? 1}`).join(','), gpsMode, speed, tests,
    build, // the last «▶ Играть» of this quest in this tab (debug tracker)
    players: players.map(p => {
      const st = p.state;
      const v = viewOf(quest, st);
      return {
        name: p.name, online: p.online, queued: p.outbox?.items?.length || 0,
        walkedM: Math.round(p.stats?.walkedM || 0), teleports: p.stats?.teleports || 0, blocked: p.stats?.blocked || 0,
        started: st.startedAt ? new Date(st.startedAt).toISOString() : null,
        finished: st.finished ? {node: st.finished.node, title: title(st.finished.node), minutes: Math.round((st.finished.at - st.startedAt) / 6000) / 10} : null,
        points: v.points, vars: st.vars, bag: (v.bag || []).map(i => i.id),
        now: v.items.map(i => i.title || i.id),
        done: Object.entries(st.done).map(([id, d]) => ({id, title: title(id), minutes: Math.round((d.ms || 0) / 6000) / 10, points: d.points ?? null, failed: Boolean(d.failed)})),
        waiting: Object.keys(st.waiting).map(title),
        hints: st.diary.filter(d => d.kind === 'hint').length,
        wrong: Object.values(st.active).reduce((s, a) => s + (a.attempts || 0), 0),
      };
    }),
    // Times in the organizer's zone (Erfurt), as in the lab journal.
    journal: log.slice(-JOURNAL_MAX).map(e => ({t: new Date(e.at).toLocaleTimeString('ru-RU', {timeZone: 'Europe/Berlin'}), who: names.get(e.player) || '', kind: e.kind, text: e.text})),
  };
}

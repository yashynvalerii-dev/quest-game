// «План работ» on the organizer screen (owner 2026-11-29): what is done, what is being built now, what comes next.
// The steps live in public/locales/ru-plan.js.
import {t} from './i18n.js';
import plan from './locales/ru-plan.js';

const MARK = {done: '✓', now: '▶', next: '○', later: '◌', idea: '·'};

export function renderPlan(list, steps = plan) {
  list.textContent = '';
  for (const s of steps) {
    const li = document.createElement('li');
    li.className = `plan-step is-${s.status}`;
    const mark = document.createElement('span');
    mark.className = 'plan-mark';
    mark.textContent = MARK[s.status] || '○';
    mark.title = t(`plan.${s.status}`);
    const body = document.createElement('div');
    const head = document.createElement('strong');
    head.textContent = s.title;
    const sub = document.createElement('small');
    sub.textContent = [t(`plan.${s.status}`) + (s.date ? ` ${s.date}` : ''), s.note].filter(Boolean).join(' · ');
    body.append(head, sub);
    li.append(mark, body);
    list.append(li);
  }
}

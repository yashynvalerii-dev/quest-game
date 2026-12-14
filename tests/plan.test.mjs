import test from 'node:test';
import assert from 'node:assert/strict';
import plan from '../public/locales/ru-plan.js';
import ru from '../public/locales/ru.js';

test('work plan: known statuses, done steps dated, one step in progress, texts for every status', () => {
  const order = ['done', 'now', 'next', 'later', 'idea']; // later — the backlog after the first real quest (audit 14.12)
  assert.ok(plan.length > 0);
  for (const s of plan) {
    assert.ok(order.includes(s.status), s.title);
    assert.ok(s.title && s.note, s.title);
    if (s.status === 'done') assert.match(s.date, /^\d{2}\.\d{2}$/, s.title);
    assert.ok(ru[`plan.${s.status}`], s.status);
  }
  assert.ok(plan.some(s => s.status === 'now'));
  // in order: done → now → next → later → idea
  const ranks = plan.map(s => order.indexOf(s.status));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
});

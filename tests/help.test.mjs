// «Справочник»: every topic is complete, every field key it names exists, labels find their topics.
import test from 'node:test';
import assert from 'node:assert/strict';
import {HELP, HELP_GROUPS} from '../public/locales/ru-help.js';
import ru from '../public/locales/ru.js';

const tr = k => ru[k] ?? k;
test('help topics: a group, a title, a short tip, a body and an example; labels are real locale keys', () => {
  const groups = new Set(HELP_GROUPS.map(([g]) => g));
  for (const [id, e] of Object.entries(HELP)) {
    assert.ok(groups.has(e.group), id);
    assert.ok(e.title && e.short && e.short.length <= 140 && e.body.length && e.example, id);
    for (const key of e.labels) assert.ok(key in ru, `${id}: ${key}`);
  }
});

test('field labels find their topic; unknown labels find nothing', async () => {
  globalThis.document ??= undefined;
  const {helpIndex, topicOf} = await import('../public/help.js');
  const index = helpIndex(tr);
  assert.equal(topicOf(tr('ed.f.radius'), index), 'radius');
  assert.equal(topicOf(`${tr('ed.flag.egg-long')}`, index), 'egg');
  assert.equal(topicOf(tr('ed.item.take'), index), 'take');
  assert.equal(topicOf('Что-то совсем другое', index), null);
});

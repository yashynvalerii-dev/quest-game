// Every note the engine emits has its line in the lab journal (QA 2026-12-08: raw «lab.note.item-zone-in» was shown).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hasKey} from '../public/i18n.js';
import '../public/locales/ru.js';

test('each note type of the engine has a «lab.note.*» text', () => {
  const src = readFileSync(new URL('../public/engine/game.js', import.meta.url), 'utf8');
  const types = new Set([...src.matchAll(/note\(\{type: (?:[a-z]+ \? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap(m => [m[1], m[2]]).filter(Boolean));
  assert.ok(types.has('item-zone-in') && types.has('task-ready'));
  const missing = [...types].filter(x => !hasKey(`lab.note.${x}`));
  assert.deepEqual(missing, []);
});

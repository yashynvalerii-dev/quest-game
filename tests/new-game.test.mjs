// D-070: «Начать заново» on the player's phone — allowed unless the organizer switched it off (competitions).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateQuest, newQuest} from '../public/quest/format.js';

test('settings.restart: boolean only', () => {
  const q = newQuest('q-ng', 't');
  for (const [v, ok] of [[undefined, true], [false, true], [true, true], ['no', false]]) {
    const r = validateQuest({...q, settings: {...q.settings, restart: v}});
    const issues = r.issues || r.errors || [];
    assert.equal(!issues.some(e => e.code === 'settings.mode'), ok, String(v));
  }
});

test('the phone offers «Начать заново» only where the quest allows it; the report goes on with a mark', () => {
  const play = readFileSync(new URL('../public/play.js', import.meta.url), 'utf8');
  assert.match(play, /get restart\(\) \{ return quest\?\.settings\?\.restart === false \? null : restart; \}/);
  assert.match(play, /confirm\(t\('play\.restart\.ask'\)\)/, 'asked first');
  assert.match(play, /addEvent\(field, 'restart'/);
  assert.match(play, /st = newGame\(quest, cloud\.uid\(\), me, newRun\(\)\)/, 'a new playthrough, the same name and team');
  const log = readFileSync(new URL('../public/player/fieldlog.js', import.meta.url), 'utf8');
  assert.match(log, /restart: `🔄 игрок начал заново/);
});

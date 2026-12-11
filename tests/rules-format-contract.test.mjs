// The database rules and the quest format must agree on the script (2026-12-09: «Вести квест кодом» wrote
// script.mode, the rules refused it — permission-denied). A contract test: every key the format accepts in
// `script` is allowed by firestore.rules, and the format refuses what the rules refuse.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateQuest} from '../public/quest/format.js';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const base = script => ({format: 'quest-game/scenario', formatVersion: 2, id: 'q', title: 'q', status: 'draft',
  settings: {scoring: 'none', mode: 'event', contact: 'x'}, vars: [], participants: [], activities: [], nodes: [], edges: [],
  zones: [], items: [], characters: [], script});
const scriptOk = s => !validateQuest(base(s)).issues.some(i => i.code === 'quest.script');

test('the rules allow every script key of the format, and only those', () => {
  const m = rules.match(/d\.script\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/);
  assert.ok(m, 'the script check is in firestore.rules');
  const keys = m[1].split(',').map(s => s.trim().replace(/'/g, '')).sort();
  assert.deepEqual(keys, ['blocks', 'code', 'mode']);
  assert.ok(scriptOk({code: 'x', blocks: {}}));
  assert.ok(scriptOk({mode: 'code', code: 'x'}));
  assert.ok(!scriptOk({mode: 'blocks', code: 'x'}), 'the format refuses another mode, as the rules do');
  assert.ok(!scriptOk({code: 'x', evil: 1}));
  assert.match(rules, /d\.script\.mode == 'code'/);
});

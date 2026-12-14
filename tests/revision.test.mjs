// Owner 2026-12-14 (field test 2): which version of the scenario a game plays — a content hash, shown in the editor,
// on the phone and in the report; the editor sends new versions (automatically by default) and says when they differ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {revisionOf, stamped, unstamp} from '../public/quest/revision.js';

const q = {id: 'q1', title: 'T', zones: [{id: 'z1', place: {lat: 1, lon: 2}}], script: {code: 'onStart(function(){})'}};

test('the revision depends on the content only, not on the order of keys (the cloud reorders them)', () => {
  const shuffled = {script: {code: 'onStart(function(){})'}, zones: [{place: {lon: 2, lat: 1}, id: 'z1'}], title: 'T', id: 'q1'};
  assert.equal(revisionOf(q), revisionOf(shuffled));
  assert.match(revisionOf(q), /^r[0-9a-z]{6}$/);
  assert.notEqual(revisionOf(q), revisionOf({...q, script: {code: 'onStart(function(){ log(1); })'}}), 'a code change → a new revision');
});

test('a game copy carries its stamp; the stamp is not part of the revision; old copies have none', () => {
  const s = stamped(q, 1000);
  assert.deepEqual(s.publish, {rev: revisionOf(q), at: 1000});
  assert.equal(revisionOf(s), revisionOf(q));
  const back = unstamp(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.quest, q);
  assert.equal(back.publish.rev, revisionOf(q));
  assert.deepEqual(unstamp(q), {quest: q, publish: null});
});

test('the editor shows the game version and sends after saving; the phone shows it and takes the latest on restart', () => {
  const ed = readFileSync(new URL('../public/constructor.js', import.meta.url), 'utf8');
  assert.match(ed, /syncParty\(\{push: true\}\)/, 'automatic sending after a save');
  assert.match(ed, /t\('ed\.party\.ver-old'\)/);
  assert.match(ed, /t\('ed\.party\.auto'\)/);
  const play = readFileSync(new URL('../public/play.js', import.meta.url), 'utf8');
  assert.match(play, /const p = await cloud\.party\.read\(code\)[\s\S]{0,120}quest = upgraded\(p\.quest\); publish = p\.publish;/);
  const screen = readFileSync(new URL('../public/player/screen.js', import.meta.url), 'utf8');
  assert.match(screen, /сц\. \$\{opts\.scenarioRev\}/);
});

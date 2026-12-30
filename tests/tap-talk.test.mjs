// D-109 (owner 2026-12-30): a character's «нажми» opens the talk at once; other places open «Сейчас».
import test from 'node:test';
import assert from 'node:assert/strict';
import {tapAction} from '../public/player/invites.js';

const view = {near: [{id: 'npc1', commands: [{id: 'talk'}]}, {id: 'npc2', commands: [{id: 'talk', off: 'Занят'}]}, {id: 'box', commands: [{id: 'search'}]}]};
test('a character in reach: the talk starts', () => {
  assert.deepEqual(tapAction({key: 'char:npc1'}, view), {type: 'command', obj: 'npc1', command: 'talk'});
});
test('grey talk, zones, tasks and characters out of reach: «Сейчас» as before', () => {
  assert.equal(tapAction({key: 'char:npc2'}, view), null);
  assert.equal(tapAction({key: 'zone:box'}, view), null);
  assert.equal(tapAction({key: 'task:t1'}, view), null);
  assert.equal(tapAction({key: 'char:far'}, view), null);
  assert.equal(tapAction(null, view), null);
});

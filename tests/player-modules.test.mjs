// The phone's modules load (a syntax slip in a screen module is caught here, not only by the browser check).
import test from 'node:test';
import assert from 'node:assert/strict';

test('player screen modules import', async () => {
  for (const m of ['../public/player/screen.js', '../public/player/map.js', '../public/player/minigame.js']) {
    const mod = await import(m);
    assert.ok(Object.keys(mod).length, m);
  }
  const {teamBar} = await import('../public/player/screen.js');
  assert.equal(teamBar(null, 'now', null), null, 'no team, not the map tab: no bar');
  assert.equal(teamBar(null, 'diary', {}), null, 'the map tools only on the map tab');
});

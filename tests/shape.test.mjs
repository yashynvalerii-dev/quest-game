// Arrival by contour (public/engine/shape.js): distance to an object and the drawn zone agree.
// Coordinates are made up (around 0/0 — no real places in the repository).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../public/engine/shape.js');
const M = 1 / 111195; // ~ one metre in degrees at the equator
const sq = (x0, y0, w, h) => [[y0 * M, x0 * M], [y0 * M, (x0 + w) * M], [(y0 + h) * M, (x0 + w) * M], [(y0 + h) * M, x0 * M], [y0 * M, x0 * M]];
const at = (x, y) => ({lat: y * M, lon: x * M});

test('distance to an area: 0 inside, metres to the edge outside; holes and L-shapes', () => {
  const house = {type: 'area', rings: [sq(0, 0, 100, 50)]};
  assert.equal(S.shapeDistanceM(house, at(50, 25)), 0);
  assert.ok(Math.abs(S.shapeDistanceM(house, at(50, 60)) - 10) < 0.05);
  assert.ok(Math.abs(S.shapeDistanceM(house, at(103, 54)) - 5) < 0.05); // corner: 3-4-5
  const yard = {type: 'area', rings: [sq(0, 0, 100, 100), sq(30, 30, 40, 40)]}; // a courtyard is a hole
  assert.ok(Math.abs(S.shapeDistanceM(yard, at(50, 50)) - 20) < 0.05);
  assert.equal(S.shapeDistanceM(yard, at(10, 10)), 0);
  const L = {type: 'area', rings: [[[0, 0], [0, 100 * M], [20 * M, 100 * M], [20 * M, 20 * M], [100 * M, 20 * M], [100 * M, 0], [0, 0]]]};
  const centre = at(40, 40); // the average of an L lies outside it
  assert.ok(S.shapeDistanceM(L, centre) > 0);
  assert.equal(S.shapeDistanceM(L, S.pointIn(L, centre)), 0);
  assert.equal(S.shapeDistanceM(null, centre), Infinity);
});

test('distance to a line: metres to the nearest segment', () => {
  const street = {type: 'line', path: [[0, 0], [0, 200 * M], [100 * M, 200 * M]]};
  assert.ok(Math.abs(S.shapeDistanceM(street, at(100, 7)) - 7) < 0.05);
  assert.ok(Math.abs(S.shapeDistanceM(street, at(205, 50)) - 5) < 0.05);
  assert.ok(Math.abs(S.shapeDistanceM(street, at(-3, -4)) - 5) < 0.05);
});

// Non-zero winding over all pieces = "inside the drawn zone".
function inDrawn(pieces, p) {
  let w = 0;
  for (const r of pieces) {
    for (let i = 0; i < r.length - 1; i += 1) {
      const [ay, ax] = r[i];
      const [by, bx] = r[i + 1];
      const cross = (bx - ax) * (p.lat - ay) - (p.lon - ax) * (by - ay);
      if (ay <= p.lat) { if (by > p.lat && cross > 0) w += 1; } else if (by <= p.lat && cross < 0) w -= 1;
    }
  }
  return w !== 0;
}

test('the drawn zone is exactly what counts: inside the drawing ⇔ within the GPS margin (± the drawing step)', () => {
  const shapes = [
    {type: 'area', rings: [sq(0, 0, 100, 100), sq(30, 30, 40, 40)]},
    {type: 'area', rings: [[[0, 0], [0, 100 * M], [20 * M, 100 * M], [20 * M, 20 * M], [100 * M, 20 * M], [100 * M, 0], [0, 0]]]},
    {type: 'line', path: [[0, 0], [0, 200 * M], [100 * M, 200 * M]]},
  ];
  const margin = 15;
  let seed = 7;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (const shape of shapes) {
    const pieces = S.zonePieces(shape, margin);
    let checked = 0;
    for (let k = 0; k < 3000; k += 1) {
      const p = at(-40 + rnd() * 260, -40 + rnd() * 280);
      const d = S.shapeDistanceM(shape, p);
      if (Math.abs(d - margin) < 0.6) continue; // the 16-sided discs sit 2 % around the true circle
      assert.equal(inDrawn(pieces, p), d <= margin, `${shape.type} d=${d.toFixed(2)}`);
      checked += 1;
    }
    assert.ok(checked > 2500);
  }
  assert.deepEqual(S.zonePieces(null, 10), []);
});

test('shape checks and simplification', () => {
  assert.ok(S.isShape({type: 'area', rings: [sq(0, 0, 10, 10)]}));
  assert.ok(!S.isShape({type: 'area', rings: [[[0, 0], [1, 1]]]}));
  assert.ok(S.isShape({type: 'line', path: [[0, 0], [0, 1]]}));
  assert.ok(!S.isShape({type: 'line', path: [[0, 0], [0, 200]]}));
  const long = {type: 'line', path: Array.from({length: 1000}, (_, i) => [0, i * M])};
  const cut = S.simplify(long, 100);
  assert.equal(cut.path.length, 100);
  assert.deepEqual(cut.path.at(-1), long.path.at(-1));
  assert.equal(S.pointCount(cut), 100);
});

test('arrival by contour: inside the building or within the GPS margin, steady 2 s, exit buffer', async () => {
  const {arrivalStep, zoneRadius} = await import('../public/engine/arrival.js');
  const place = {kind: 'object', lat: 25 * M, lon: 50 * M, radiusM: 60, playerRadiusM: 10, exitBufferPct: 20,
    shape: {type: 'area', rings: [sq(0, 0, 100, 50)]}};
  assert.equal(zoneRadius(place), 10);
  const walk = (pts, prev = {goodSince: null, inside: false}) => {
    let st = prev;
    let t = 1000;
    for (const p of pts) { t += 1000; st = arrivalStep(place, {...at(...p), accuracy: 5, at: t}, t, st); }
    return st;
  };
  // 30 m from the long side: far for the contour (a 60 m circle around the centre would have counted it)
  assert.equal(walk([[50, 80], [50, 80], [50, 80], [50, 80]]).inside, false);
  // 8 m from the long side, 3 samples = 2 s steady → here
  const here = walk([[50, 58], [50, 58], [50, 58]]);
  assert.equal(here.inside, true);
  assert.ok(Math.abs(here.distance - 8) < 0.1);
  // stays inside up to margin + 20 % (12 m), leaves beyond
  assert.equal(walk([[50, 61.5]], here).inside, true);
  assert.equal(walk([[50, 63]], here).inside, false);
  // inside the building: distance 0
  assert.equal(walk([[30, 20], [30, 20], [30, 20]]).distance, 0);
  // a contour with a thin margin still accepts ordinary GPS accuracy (10 m)
  const thin = {...place, playerRadiusM: 3};
  assert.equal(arrivalStep(thin, {...at(50, 20), accuracy: 9, at: 5000}, 5000).valid, true);
  // a circle place behaves as before
  const circle = {kind: 'circle', lat: 25 * M, lon: 50 * M, radiusM: 60, playerRadiusM: 10, exitBufferPct: 20};
  assert.equal(zoneRadius(circle), 70);
});

test('a quest with a contour task: the validator accepts it, the lab test file walks into it', async () => {
  const {validateQuest, newQuest, newTask} = await import('../public/quest/format.js');
  const {runLab} = await import('../public/engine/runner.js');
  const q = newQuest('contour-test', 'Контур');
  q.settings.contact = 'чат';
  const L = [[0, 0], [0, 100 * M], [20 * M, 100 * M], [20 * M, 20 * M], [100 * M, 20 * M], [100 * M, 0], [0, 0]];
  const task = {...newTask('t1', {lat: 40 * M, lon: 40 * M}), title: 'Угол', text: 'Подойдите к зданию',
    place: {kind: 'object', lat: 40 * M, lon: 40 * M, radiusM: 60, playerRadiusM: 5, exitBufferPct: 15, osm: 'way/1', shape: {type: 'area', rings: [L]}}};
  q.nodes = [task, {id: 'end', type: 'finish', text: 'Готово'}];
  q.start = 't1';
  q.edges = [{from: 't1', to: 'end'}];
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  assert.ok(validateQuest({...q, nodes: [{...task, place: {...task.place, shape: {type: 'area', rings: [[[0, 0]]]}}}, q.nodes[1]]}).issues.some(i => i.code === 'place.shape'));
  const run = runLab(q, {format: 'quest-game/lab-run', version: 1, steps: [
    {do: 'start'}, {do: 'at', node: 't1'}, {do: 'confirm', node: 't1'}, {expect: {finished: 'end'}}]});
  assert.ok(run.ok, JSON.stringify(run.results.filter(r => !r.pass)));
});

test('the dashed border of the zone lies where the engine stops counting (margin ± one grid step)', () => {
  for (const shape of [{type: 'area', rings: [sq(0, 0, 100, 50)]}, {type: 'line', path: [[0, 0], [0, 200 * M], [100 * M, 200 * M]]}]) {
    const rings = S.zoneOutline(shape, 20);
    assert.ok(rings.length >= 1);
    for (const r of rings) {
      for (const [lat, lon] of r) {
        const dd = S.shapeDistanceM(shape, {lat, lon});
        assert.ok(Math.abs(dd - 20) < 2.5, `${shape.type}: ${dd.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(S.zoneOutline(null, 5), []);
});

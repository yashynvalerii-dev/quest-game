import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutKordon, applyKordon, direction, sectorCode, azimuthLegs, practiceVars, AROUND} from '../public/world/around-me.js';

// a synthetic town around (50.98, 11.03): a street grid every 60 m, homes in the north-east, garages in the west,
// a primary road along y = -300 m, a railway along x = 500 m
const C = {lat: 50.98, lon: 11.03};
const k = Math.cos(C.lat * Math.PI / 180);
const ll = (x, y) => [C.lat + y / 110540, C.lon + x / (111320 * k)];
const line = (tags, pts) => ({shape: 'line', tags, latlngs: pts.map(([x, y]) => ll(x, y))});
const box = (tags, x, y, w = 12, h = 12) => ({shape: 'area', tags, latlngs: [ll(x, y), ll(x + w, y), ll(x + w, y + h), ll(x, y + h), ll(x, y)]});
function town() {
  const o = [];
  for (let v = -840; v <= 840; v += 60) {
    o.push(line({highway: 'residential'}, [[-840, v], [840, v]]));
    o.push(line({highway: 'footway'}, [[v, -840], [v, 840]]));
  }
  o.push(line({highway: 'primary'}, [[-900, -300], [900, -300]]));
  o.push(line({railway: 'rail'}, [[500, -900], [500, 900]]));
  for (let x = 200; x < 420; x += 25) for (let y = 200; y < 420; y += 25) o.push(box({building: 'house'}, x, y));
  o.push(box({landuse: 'garages'}, -260, 160, 120, 80));
  for (let x = -250; x < -150; x += 30) o.push(box({building: 'garages'}, x, 170, 20, 10));
  return o;
}
const toXY = p => ({x: (p.lon - C.lon) * 111320 * k, y: (p.lat - C.lat) * 110540});
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('the village goes where the homes are, the ATP to the garages, every point on a way and away from danger', async () => {
  const r = layoutKordon(town(), C, 7);
  assert.ok(r.ok, r.reason);
  const v = toXY(r.places.village), a = toXY(r.places.atp);
  assert.ok(v.x > 150 && v.y > 150, `village ${JSON.stringify(v)}`);
  assert.ok(d(v, a) >= AROUND.work.minM && d(v, a) <= AROUND.work.maxM);
  assert.equal(r.report.work, 'garages');
  for (const [id, p] of Object.entries(r.places)) {
    const q = toXY(p);
    assert.ok(Math.abs(q.y + 300) >= AROUND.roadGapM, `${id} by the primary road`);
    assert.ok(Math.abs(q.x - 500) >= AROUND.railGapM, `${id} by the railway`);
    if (!['village', 'atp'].includes(id)) assert.ok(Math.abs(((q.y % 60) + 60) % 60) < 1 || Math.abs(((q.x % 60) + 60) % 60) < 1 || Math.abs(((q.y % 60) + 60) % 60 - 60) < 1 || Math.abs(((q.x % 60) + 60) % 60 - 60) < 1, `${id} not on a way`);
  }
  for (const id of ['camp', 'stash', 'local', 'trader', 'lhome']) assert.ok(d(toXY(r.places[id]), v) <= AROUND.village.radiusM);
  for (const id of ['safe', 'signal']) { const q = d(toXY(r.places[id]), v); assert.ok(q >= AROUND.outer.minM && q <= AROUND.outer.maxM, `${id} ${q}`); }
  assert.ok(d(toXY(r.places.safe), toXY(r.places.signal)) >= AROUND.outer.gapM);
  // the caches ladder (owner 2027-01-01): out of the village, 100 m from each other; the first nearer; the beacon in the detector's reach
  const out = ['safe', 'signal', 'hide1', 'hide2', 'hide3', 'beacon'];
  for (const x of out) for (const y of out) if (x < y) assert.ok(d(toXY(r.places[x]), toXY(r.places[y])) >= AROUND.outer.gapM, `${x}–${y}`);
  const h1 = d(toXY(r.places.hide1), v); assert.ok(h1 >= AROUND.firstM[0] && h1 <= AROUND.firstM[1], `hide1 ${h1}`);
  assert.ok(d(toXY(r.places.beacon), toXY(r.places.camp)) <= AROUND.beaconM, 'the beacon is heard from the trader');
  for (const id of ['hide2', 'hide3', 'beacon']) assert.ok(r.alternates[id].length, `${id} has spare spots`);
  assert.equal(r.where.stashCell, sectorCode({kind: 'circle', ...r.places.stash, radiusM: AROUND.zoneM}));
  assert.match(r.where.stashCell, /^[0-9b-hjkmnp-z]{7}$/);
  // the trader's board (owner 2027-01-02): 8 practice spots, apart from the story and each other; «pd» = «pr»; words per spot
  const pr = Array.from({length: 8}, (_, i) => r.places[`pr${i + 1}`]);
  assert.equal(r.where.prCount, 8);
  for (let i = 0; i < 8; i++) { assert.deepEqual(r.places[`pd${i + 1}`], pr[i]); for (const o of out) assert.ok(d(toXY(pr[i]), toXY(r.places[o])) >= AROUND.outer.gapM, `pr${i + 1}–${o}`); }
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) assert.ok(d(toXY(pr[i]), toXY(pr[j])) >= AROUND.practice.gapM);
  assert.equal(r.where.prProj.length, 8); for (const x of r.where.prProj) assert.match(x, /^\d{1,3}:\d+$/);
  assert.equal(r.where.prWords.length, 8);
  // the legends (owner 2027-01-02): КП places for every spot, legs 40–160 m, the last ≤ 150 m; an empty legend = unfit spot
  const legends = r.where.prLegs;
  assert.equal(legends.length, 8);
  for (let i = 0; i < 8; i++) for (const k of 'abcd') assert.ok(r.places[`pk${i + 1}${k}`], `pk${i + 1}${k}`);
  for (const L of legends.filter(Boolean)) {
    const legs = L.split('|').map(x => x.split(':'));
    assert.ok(legs.length <= AROUND.legs.most + 1);
    legs.slice(0, -1).forEach(([b, m, w]) => { assert.ok(+m >= 40 && +m <= 160, `leg ${m}`); assert.ok(w); assert.ok(+b >= 0 && +b < 360); });
    assert.ok(+legs.at(-1)[1] <= AROUND.legs.maxM + 20 && legs.at(-1).length === 2, 'the cache leg has no landmark word');
  }
  for (const [id, list] of Object.entries(r.alternates)) for (const a of list) { const q = d(toXY(a), toXY(r.places[id === 'lhome' ? 'lhome' : id])); assert.ok(q >= 29 && q <= 151, `${id} spare ${q}`); }
  assert.ok(Object.values(r.alternates).some(l => l.length), 'spare spots exist');
  assert.deepEqual(r.places.soldier, r.places.post);
  const {sectorCover, sectorDistance} = await import('../public/engine/nav.js');
  assert.ok(sectorDistance(sectorCover({kind: 'circle', ...r.places.village, radiusM: AROUND.village.radiusM}, 'x').cells, r.places.post) > 0, 'the blockpost is outside the village sectors');
  for (const id of ['sci', 'zp1', 'zp3', 'zp4']) assert.ok(d(toXY(r.places[id]), a) <= AROUND.work.radiusM);
  assert.ok(d(toXY(r.places.post), v) > AROUND.village.radiusM + 15);
});
test('the same seed gives the same world, another seed another one', () => {
  assert.deepEqual(layoutKordon(town(), C, 3), layoutKordon(town(), C, 3));
  assert.notDeepEqual(layoutKordon(town(), C, 3).places, layoutKordon(town(), C, 4).places);
});
test('no ways or no homes — a plain reason, not a broken world', () => {
  assert.equal(layoutKordon([], C, 1).reason, 'few-ways');
  const noHomes = town().filter(o => !o.tags.building);
  assert.equal(layoutKordon(noHomes, C, 1).reason, 'no-village');
});
test('the template gets the places, the words and its own id; the Brand map is dropped', () => {
  const tpl = {id: 'q-kordon', title: 'Кордон', settings: {areas: ['x'], scoring: 'none'},
    zones: [{id: 'village', place: {kind: 'object'}}, {id: 'camp', place: {}}],
    characters: [{id: 'trader', place: {}}], vars: [{id: 'campWhere', initial: 'Brand'}, {id: 'rank', initial: 'Отмычка'}]};
  const r = layoutKordon(town(), C, 7);
  const q = applyKordon(tpl, r);
  assert.equal(q.id, 'q-kordon-here');
  assert.equal(q.settings.areas, undefined);
  assert.equal(q.zones[0].place.radiusM, AROUND.village.radiusM);
  assert.equal(q.zones[1].place.radiusM, AROUND.zoneM);
  assert.equal(q.characters[0].place.lat, r.places.trader.lat);
  assert.equal(q.vars[0].initial, r.where.campWhere);
  assert.equal(tpl.id, 'q-kordon', 'the template stays as it was');
  assert.throws(() => applyKordon({...tpl, zones: [...tpl.zones, {id: 'other', place: {}}]}, r), /other/);
});
test('directions in words', () => {
  assert.equal(direction({x: 0, y: 0}, {x: 10, y: 10}), 'северо-восточнее');
  assert.equal(direction({x: 0, y: 0}, {x: -10, y: 0}), 'западнее');
});

test('the catalog keeps only known generators; the box and the best GPS fix', async () => {
  const {cleanCatalog} = await import('../public/catalog.js');
  const items = cleanCatalog({items: [{slug: 'k', file: 'items/k/quest.json', generator: 'kordon-v1'}, {slug: 'x', file: 'items/x/quest.json', generator: 'evil'}]});
  assert.deepEqual(items.map(i => i.generator).sort(), ['', 'kordon-v1']);
  const {boxAround, bestFix} = await import('../public/world/around-me-ui.js');
  const b = boxAround({lat: 50, lon: 11}, 1000);
  assert.ok(Math.abs((b.north - b.south) * 110540 - 2000) < 1);
  const fixes = [{accuracy: 80}, {accuracy: 40}, {accuracy: 12}];
  const geo = {watchPosition: ok => { for (const f of fixes) ok({coords: {latitude: 50, longitude: 11, accuracy: f.accuracy}}); return 1; }, clearWatch: () => {}};
  assert.equal((await bestFix(geo, 50)).accuracy, 12);
  assert.equal(await bestFix(null, 10), null);
});

test('the board\'s words fit the variables of a quest (format check)', async () => {
  const {validateQuest} = await import('../public/quest/format.js');
  const r = layoutKordon(town(), C, 11); assert.ok(r.ok);
  const vars = ['prProj', 'prWords', 'prLegs'].map(id => ({id, kind: 'list', initial: r.where[id]})).concat({id: 'prCount', kind: 'number', initial: r.where.prCount});
  const issues = validateQuest({format: 'quest-game/scenario', formatVersion: 2, id: 'q-x', title: 'x', status: 'draft', vars, nodes: [], edges: []}).issues;
  assert.ok(!issues.some(i => i.code === 'var.initial'), JSON.stringify(issues.filter(i => i.code === 'var.initial')));
});
test('a legend: legs from landmark to landmark toward the target; a plain point only where no landmark reaches', () => {
  const start = {lat: 52, lon: 13}, m = (dy, dx) => ({lat: 52 + dy / 110540, lon: 13 + dx / (111320 * Math.cos(52 * Math.PI / 180))});
  const target = m(400, 0);
  const marks = [{...m(110, 5), word: 'перекрёсток дорожек'}, {...m(220, -5), word: 'остановка'}, {...m(330, 0), word: 'перекрёсток улиц'}, {...m(100, 300), word: 'в стороне'}];
  const legs = azimuthLegs(start, target, marks);
  assert.deepEqual(legs.map(l => l.word), ['перекрёсток дорожек', 'остановка', 'перекрёсток улиц']);
  const plain = azimuthLegs(start, target, [], [m(120, 0), m(240, 0), m(350, 0)]);
  assert.ok(plain.length && plain.every(l => l.word === 'контрольная точка'));
  const v = practiceVars(start, start, [target], [legs]);
  assert.match(v.prLegs[0], /^\d+:110:перекрёсток дорожек\|\d+:\d+:остановка\|\d+:\d+:перекрёсток улиц\|\d+:\d+$/);
  assert.deepEqual(practiceVars(start, start, [m(600, 0)], [[]]).prLegs, [''], 'no legs and far — not for a legend');
});

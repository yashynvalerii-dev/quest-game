// K3.3: ordering Broker areas from the studio (public/map/order.js) and the area source's order calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {verdictOf, bboxOf, freezeOk, sizeText, withOrder, areaLabel} from '../public/map/order.js';
import {createAreaSource} from '../public/map/areas.js';

test('verdicts: built at once, the owner decides, refused', () => {
  assert.deepEqual(verdictOf({autoApproved: true, needsOwner: [], rejected: null}), {kind: 'auto', codes: []});
  assert.deepEqual(verdictOf({autoApproved: false, needsOwner: ['TOO_BIG_FOR_AUTO', 'NEW_LAND'], rejected: null}), {kind: 'owner', codes: ['TOO_BIG_FOR_AUTO', 'NEW_LAND']});
  assert.deepEqual(verdictOf({autoApproved: false, needsOwner: ['TOO_BIG_FOR_AUTO'], rejected: 'TOO_BIG'}), {kind: 'rejected', codes: ['TOO_BIG']});
  assert.equal(verdictOf(null), null);
});

test('boxes, freeze dates, sizes, the order list, own names', () => {
  assert.deepEqual(bboxOf({getSouth: () => 50.1234567, getWest: () => 11, getNorth: () => 50.2, getEast: () => 11.1}), {south: 50.123457, west: 11, north: 50.2, east: 11.1});
  assert.equal(bboxOf({south: 1, west: 1, north: 1, east: 2}), null);
  const today = new Date('2026-11-30T12:00:00Z');
  assert.ok(freezeOk('', today));
  assert.ok(freezeOk('2027-07-12', today));
  assert.ok(!freezeOk('2026-11-30', today));
  assert.ok(!freezeOk('2027-02-30', today));
  assert.ok(!freezeOk('12.07.2027', today));
  assert.equal(sizeText(819200), '800 КБ');
  assert.equal(sizeText(3 * 1048576), '3.0 МБ');
  let list = withOrder([], {orderId: 'a', status: 'ACCEPTED', alias: 'Эльфы'});
  list = withOrder(list, {orderId: 'b', status: 'ACCEPTED'});
  list = withOrder(list, {orderId: 'a', status: 'READY', areaId: 'x-1km2'});
  assert.deepEqual(list.map(o => [o.orderId, o.status, o.alias ?? null]), [['a', 'READY', 'Эльфы'], ['b', 'ACCEPTED', null]]);
  assert.equal(withOrder(Array.from({length: 12}, (_, i) => ({orderId: `o${i}`})), {orderId: 'new'}).length, 10);
  assert.equal(areaLabel({id: 'erfurt-2km2'}, {'erfurt-2km2': 'Erfurt_2. Игра эльфов'}), 'Erfurt_2. Игра эльфов (erfurt-2km2)');
  assert.equal(areaLabel({id: 'erfurt-2km2', name: 'erfurt-2km2'}, {}), 'erfurt-2km2');
});

test('the area source passes estimate, order and status to the Broker client', async () => {
  const calls = [];
  const client = {
    fullAreas: async () => [],
    estimateFullArea: async a => { calls.push(['estimate', a]); return {bbox: a.bbox, areaKm2: 1, estimatedBytes: 1, overlaps: [], autoApproved: true, needsOwner: [], rejected: null}; },
    orderFullArea: async o => { calls.push(['order', o]); return {sent: true, orderId: 'o1', status: 'ACCEPTED'}; },
    fullAreaOrder: async id => { calls.push(['status', id]); return {status: 'READY', reason: [], areaId: 'x-1km2'}; },
  };
  const src = createAreaSource({clientImpl: async () => client});
  const box = {south: 1, west: 2, north: 1.01, east: 2.01};
  assert.equal((await src.estimate(box)).areaKm2, 1);
  assert.equal((await src.order({bbox: box, freezeUntil: '2027-07-12'})).orderId, 'o1');
  assert.deepEqual(await src.orderStatus('o1'), {status: 'READY', reason: [], areaId: 'x-1km2'});
  assert.deepEqual(calls[1], ['order', {bbox: box, app: 'quest-game', freezeUntil: '2027-07-12'}]);
});

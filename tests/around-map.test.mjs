import test from 'node:test';
import assert from 'node:assert/strict';
import {aroundObjects} from '../public/world/around-map.js';

const box = {south: 50.99, west: 11.02, north: 51.0, east: 11.04};
const light = {load: async () => [{key: 'light'}]};
const mem = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m}; };
const source = over => ({list: async () => [], estimate: async () => ({needsOwner: [], rejected: null}), order: async () => ({sent: true, orderId: 'o1'}),
  orderStatus: async () => ({status: 'READY', areaId: 'a1'}), load: async id => ({objects: [{key: id}]}), ...over});

test('an area Broker already has around the place is used, nothing is ordered', async () => {
  let ordered = false;
  const r = await aroundObjects({box, light, storage: mem(), areas: source({list: async () => [{id: 'big', bbox: {south: 50, west: 11, north: 52, east: 12}}], order: async () => { ordered = true; }})});
  assert.equal(r.source, 'broker'); assert.equal(r.areaId, 'big'); assert.equal(ordered, false);
});

test('otherwise the box is ordered, waited for and loaded; the memory is cleared', async () => {
  const storage = mem(), codes = [];
  let polls = 0, t = 0;
  const r = await aroundObjects({box, light, storage, sleep: async ms => { t += ms; }, now: () => t, onStatus: c => codes.push(c),
    areas: source({orderStatus: async () => (++polls < 3 ? {status: 'ACCEPTED'} : {status: 'READY', areaId: 'new'})})});
  assert.equal(r.source, 'broker'); assert.equal(r.areaId, 'new'); assert.equal(polls, 3);
  assert.ok(codes.includes('broker-order') && codes.includes('broker-wait') && codes.includes('broker-load'));
  assert.equal(storage.m.size, 0);
});

test('an order already on its way is resumed, not repeated', async () => {
  const storage = mem(); let t = 1000;
  storage.setItem('qg.around.order', JSON.stringify({orderId: 'old', bbox: {south: 50.9, west: 11, north: 51.1, east: 11.1}, at: 900}));
  let ordered = false, asked = '';
  const r = await aroundObjects({box, light, storage, now: () => t, areas: source({order: async () => { ordered = true; return {sent: true, orderId: 'x'}; }, orderStatus: async id => { asked = id; return {status: 'READY', areaId: 'a'}; }})});
  assert.equal(ordered, false); assert.equal(asked, 'old'); assert.equal(r.source, 'broker');
});

test('the light map when Broker cannot give the full one, with the reason', async () => {
  const why = async areas => (await aroundObjects({box, light, storage: mem(), areas, sleep: async () => {}})).why;
  assert.equal(await why(null), 'no-broker');
  assert.equal(await why(source({list: async () => { throw new Error('net'); }})), 'offline');
  assert.equal(await why(source({estimate: async () => ({needsOwner: ['NEW_LAND'], rejected: null})})), 'new-land');
  assert.equal(await why(source({estimate: async () => ({needsOwner: [], rejected: 'TOO_BIG'})})), 'too-big');
  assert.equal(await why(source({order: async () => ({sent: false})})), 'not-sent');
  assert.equal(await why(source({orderStatus: async () => ({status: 'NEEDS_OWNER'})})), 'needs-owner');
  let t = 0;
  assert.equal((await aroundObjects({box, light, storage: mem(), areas: source({orderStatus: async () => ({status: 'ACCEPTED'})}), sleep: async ms => { t += ms; }, now: () => t})).why, 'timeout');
  const storage = mem();
  const r = await aroundObjects({box, light, storage, skipped: () => true, areas: source({orderStatus: async () => ({status: 'ACCEPTED'})})});
  assert.equal(r.why, 'skipped'); assert.equal(r.source, 'light');
  assert.equal(storage.m.size, 1); // the order is remembered for next time
});

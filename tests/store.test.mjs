// Saving a quest to Firestore (scenario department 2026-11-29: a contour place failed with invalid-argument).
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {toStore, fromStore} = await import('../public/quest/store.js');
const {createCloud, PROJECT} = await import('../public/cloud.js');

// Firestore's rule: no array directly inside an array.
function firestoreAccepts(v) {
  if (Array.isArray(v)) return v.every(x => !Array.isArray(x) && firestoreAccepts(x));
  if (v && typeof v === 'object') return Object.values(v).every(firestoreAccepts);
  return true;
}

const area = {type: 'area', rings: [[[50.1, 11.1], [50.2, 11.1], [50.2, 11.2], [50.1, 11.1]], [[50.12, 11.12], [50.13, 11.12], [50.13, 11.13], [50.12, 11.12]]]};
const line = {type: 'line', path: [[50.1, 11.1], [50.2, 11.2]]};
const quest = {id: 'logic-test-01', title: 'Риск или победа', start: 't1', nodes: [
  {id: 't1', type: 'task', title: 'Лаборатория', place: {kind: 'object', lat: 50.15, lon: 11.15, radiusM: 40, playerRadiusM: 10, exitBufferPct: 15, osm: 'way/1', shape: area}},
  {id: 't2', type: 'task', place: {kind: 'object', lat: 50.15, lon: 11.15, radiusM: 40, playerRadiusM: 10, exitBufferPct: 15, osm: 'way/2', shape: line}},
  {id: 'c1', type: 'choice', options: ['f1', 'f2'], optionTitles: {f1: 'вариант 1', f2: 'вариант 2'}},
], edges: [], names: [{osm: 'way/1', name: 'Заброшенная лаборатория'}], labels: [{lat: 50.1, lon: 11.1, text: 'Вход'}], vars: {}};

test('store: contours (arrays in arrays) are wrapped for Firestore and come back exactly', () => {
  assert.equal(firestoreAccepts(quest), false);
  const stored = toStore(quest);
  assert.ok(firestoreAccepts(stored));
  assert.deepEqual(fromStore(stored), quest);
  // data saved before the change has no wraps
  const old = {id: 'x', nodes: [{id: 'a', place: {kind: 'circle', lat: 1, lon: 2}}], tags: ['a', 'b']};
  assert.deepEqual(fromStore(old), old);
  assert.deepEqual(toStore(old), old);
});

test('cloud: saveQuest sends Firestore-valid data, loadQuest returns the same quest', async () => {
  const docs = new Map();
  const auth = {currentUser: {uid: 'u1', email: 'a@example.test', emailVerified: true, providerData: [{providerId: 'google.com'}]}, authStateReady: async () => {}};
  const sdk = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}), getRedirectResult: async () => null, onAuthStateChanged: () => () => {},
    GoogleAuthProvider: class { setCustomParameters() {} },
    doc: (db, col, id) => `${col}/${id}`,
    serverTimestamp: () => 'ts',
    setDoc: async (ref, data) => {
      if (!firestoreAccepts(data)) throw Object.assign(new Error('Function setDoc() called with invalid data. Nested arrays are not supported'), {code: 'invalid-argument'});
      docs.set(ref, JSON.parse(JSON.stringify(data)));
    },
    getDocFromServer: async ref => ({exists: () => docs.has(ref), data: () => docs.get(ref)}),
  };
  const cloud = await createCloud({sdk, config: {projectId: PROJECT, apiKey: 'k', authDomain: `${PROJECT}.firebaseapp.com`}});
  await cloud.saveQuest(quest);
  assert.deepEqual(await cloud.loadQuest('logic-test-01'), quest);
  await cloud.saveLabRun('logic-test-01', 't', {zones: [[1, 2]]});
});

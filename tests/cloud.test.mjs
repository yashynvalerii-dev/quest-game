// Firebase layer (public/cloud.js) and the organizer screen (public/organizer.js) with a fake SDK and fake DOM.
// The real sign-in is checked on the phone; these tests pin the rules learned in Radar Fox / STALKER GPS.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {loadConfig, createCloud, PROJECT} = await import('../public/cloud.js');
const {organizerView} = await import('../public/organizer.js');

const CONFIG = {projectId: PROJECT, apiKey: 'test-key', authDomain: `${PROJECT}.firebaseapp.com`};
const json = (body, ok = true, status = 200) => async () => ({ok, status, json: async () => body});

test('config: requires projectId, apiKey and authDomain, but not appId', async () => {
  assert.deepEqual(await loadConfig(json(CONFIG)), CONFIG);
  await assert.rejects(loadConfig(json({...CONFIG, projectId: 'radar-fox-game'})), {code: 'config/invalid'});
  await assert.rejects(loadConfig(json({...CONFIG, apiKey: ''})), {code: 'config/invalid'});
  await assert.rejects(loadConfig(json(null, false, 404)), {code: 'config/unavailable'});
});

test('authDomain is never replaced by the page host', () => {
  const source = readFileSync(new URL('../public/cloud.js', import.meta.url), 'utf8');
  assert.match(source, /initializeApp\(config,/);
  assert.doesNotMatch(source, /authDomain\s*[:=]\s*(location|globalThis\.location|window\.location)/);
});

function fakeSdk({email = 'person@example.test', verified = true, provider = 'google.com', organizer = true, popup = 'ok'} = {}) {
  const calls = [];
  const auth = {currentUser: null, authStateReady: async () => {}};
  const signedInUser = {email, emailVerified: verified, displayName: 'Valerii', providerData: [{providerId: provider}]};
  const sdk = {
    calls,
    initializeApp: (config, name) => { calls.push(['initializeApp', config.authDomain, name]); return {}; },
    getAuth: () => auth,
    getFirestore: () => ({}),
    getRedirectResult: async () => null,
    onAuthStateChanged: () => () => {},
    GoogleAuthProvider: class { setCustomParameters(p) { calls.push(['params', p]); } },
    signInWithPopup: async () => {
      calls.push(['popup']);
      if (popup === 'blocked') throw Object.assign(new Error('blocked'), {code: 'auth/popup-blocked'});
      if (popup === 'closed') throw Object.assign(new Error('closed'), {code: 'auth/popup-closed-by-user'});
      auth.currentUser = signedInUser;
    },
    signInWithRedirect: async () => { calls.push(['redirect']); },
    signOut: async () => { auth.currentUser = null; calls.push(['signOut']); },
    collection: (db, name) => ({name}),
    limit: n => ({limit: n}),
    query: (c, ...rest) => ({c, rest}),
    getDocsFromServer: async q => {
      calls.push(['getDocsFromServer', q.c.name]);
      if (!organizer) throw Object.assign(new Error('denied'), {code: 'permission-denied'});
      return {docs: []};
    },
  };
  return sdk;
}

test('sign-in uses the popup with account choice; organizer check asks the server', async () => {
  const sdk = fakeSdk();
  const cloud = await createCloud({sdk, config: CONFIG});
  assert.deepEqual(sdk.calls[0], ['initializeApp', `${PROJECT}.firebaseapp.com`, 'quest-game']);
  assert.equal(cloud.signedIn(), false);
  assert.equal(await cloud.signIn(), 'popup');
  assert.deepEqual(sdk.calls.find(c => c[0] === 'params'), ['params', {prompt: 'select_account'}]);
  assert.equal(cloud.signedIn(), true);
  assert.equal(await cloud.isOrganizer(), true);
  assert.deepEqual(sdk.calls.at(-1), ['getDocsFromServer', 'quests']);
});

test('blocked popup falls back to redirect; denied list means "not an organizer"', async () => {
  const blocked = fakeSdk({popup: 'blocked'});
  assert.equal(await (await createCloud({sdk: blocked, config: CONFIG})).signIn(), 'redirect');

  const sdk = fakeSdk({organizer: false});
  const cloud = await createCloud({sdk, config: CONFIG});
  await cloud.signIn();
  assert.equal(await cloud.isOrganizer(), false);
});

test('unverified or non-Google accounts are never organizers (no server call)', async () => {
  for (const opts of [{verified: false}, {provider: 'anonymous'}]) {
    const sdk = fakeSdk(opts);
    const cloud = await createCloud({sdk, config: CONFIG});
    await cloud.signIn();
    assert.equal(await cloud.isOrganizer(), false);
    assert.ok(!sdk.calls.some(c => c[0] === 'getDocsFromServer'));
  }
});

// --- organizer screen with a tiny fake DOM ---
function fakeRoot() {
  const make = () => {
    const handlers = {};
    return {hidden: true, disabled: false, textContent: '', dataset: {},
      addEventListener: (type, fn) => { handlers[type] = fn; }, click: () => handlers.click?.()};
  };
  const parts = {status: make(), signin: make(), signout: make()};
  return {parts, dataset: {}, querySelector: sel => parts[sel.match(/data-org="(\w+)"/)[1]]};
}

test('organizer screen: sign in → organizer; sign out → back to the button', async () => {
  const root = fakeRoot();
  const sdk = fakeSdk();
  const view = organizerView(root, {createCloudImpl: () => createCloud({sdk, config: CONFIG}), online: () => true});
  await view.open();
  assert.equal(view.state, 'signed-out');
  assert.equal(root.parts.signin.hidden, false);
  await root.parts.signin.click();
  assert.equal(view.state, 'organizer');
  assert.equal(root.parts.status.textContent, 'Вы вошли как Valerii.');
  assert.equal(root.parts.signout.hidden, false);
  await root.parts.signout.click();
  assert.equal(view.state, 'signed-out');
});

test('organizer screen: other account, closed popup, offline, missing Firebase', async () => {
  let root = fakeRoot();
  let view = organizerView(root, {createCloudImpl: () => createCloud({sdk: fakeSdk({organizer: false}), config: CONFIG}), online: () => true});
  await view.open(); await root.parts.signin.click();
  assert.equal(view.state, 'not-organizer');

  root = fakeRoot();
  view = organizerView(root, {createCloudImpl: () => createCloud({sdk: fakeSdk({popup: 'closed'}), config: CONFIG}), online: () => true});
  await view.open(); await root.parts.signin.click();
  assert.equal(view.state, 'signed-out');
  assert.equal(root.parts.status.textContent, 'Вход отменён.');

  view = organizerView(fakeRoot(), {createCloudImpl: () => assert.fail('must not load offline'), online: () => false});
  await view.open();
  assert.equal(view.state, 'offline');

  view = organizerView(fakeRoot(), {createCloudImpl: () => loadConfig(json(null, false, 404)), online: () => true});
  await view.open();
  assert.equal(view.state, 'unavailable');
});

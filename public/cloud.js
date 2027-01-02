// Quest Game Firebase layer: Google sign-in and the organizer check. Thin I/O only — screens decide what to show.
// Follows dev-hub guides FIREBASE_GOOGLE_SIGNIN.md / FIREBASE_CLOUD_DATA.md (proven in Radar Fox and STALKER GPS):
//  - config from /__/firebase/init.json; require projectId, apiKey, authDomain — NOT appId;
//  - keep the default authDomain (quest-game-city.firebaseapp.com), never the page host (redirect_uri_mismatch);
//  - signInWithPopup straight from the click, SDK preloaded; redirect only when the popup is blocked;
//  - the service worker lets /__/* through to the network.
// No keys, tokens or e-mail addresses live in this file.
import {SHARE_RE, shareDocId, shareUrl, withShared} from './lab/share.js';
import {toStore, fromStore, questToStore, questFromStore, recipeToStore, recipeFromStore} from './quest/store.js';
import {stamped, unstamp} from './quest/revision.js';

export const PROJECT = 'quest-game-city';
export const SDK_VERSION = '13.1.0'; // same pinned version as Radar Fox (works on Android Chrome since b0034)
const SDK = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/`;

export async function loadConfig(fetchImpl = globalThis.fetch) {
  const response = await fetchImpl('/__/firebase/init.json', {cache: 'no-store'});
  if (!response.ok) throw cloudError('config/unavailable', `HTTP ${response.status}`);
  const c = await response.json();
  // Fail closed: this site must belong to the Quest Game project and nothing else.
  if (!c || c.projectId !== PROJECT || !c.apiKey || !c.authDomain) throw cloudError('config/invalid', 'not the Quest Game project');
  return c;
}

export async function loadSdk() {
  const [app, auth, store, rt] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-database.js')]);
  // Realtime Database exports names Firestore has too (ref-like helpers, serverTimestamp): kept apart in sdk.rt
  return {...app, ...auth, ...store, rt};
}
// stage 5a (owner and the scenario department set it up 2026-12-06): the live party lives in Realtime Database
export const RTDB_URL = 'https://quest-game-city-default-rtdb.europe-west1.firebasedatabase.app';

export function cloudError(code, message) {
  return Object.assign(new Error(message || code), {code});
}

// One Firebase app per page: the organizer screens and the player's page share it.
let shared = null;
export function sharedCloud() { return (shared ??= createCloud().catch(e => { shared = null; throw e; })); }

// sdk/config are injectable for tests.
export async function createCloud({sdk, config} = {}) {
  config ??= await loadConfig(); // first: cheap, and fails closed on a site that is not Quest Game
  if (!sdk) {
    try { sdk = await loadSdk(); } catch (error) { throw cloudError('sdk/load', String(error?.message || error)); }
  }
  const app = sdk.initializeApp(config, 'quest-game');
  const auth = sdk.getAuth(app);
  const db = sdk.getFirestore(app);
  let redirectError = null;
  try { await sdk.getRedirectResult(auth); } catch (error) { redirectError = error; }
  await auth.authStateReady?.();

  const user = () => auth.currentUser;
  let rtdb = null;
  const google = () => Boolean(user()?.providerData?.some(p => p.providerId === 'google.com'));

  return {
    redirectError,
    onChange: callback => sdk.onAuthStateChanged(auth, callback),
    signedIn: () => google() && Boolean(user()?.emailVerified),
    displayName: () => (google() ? user().displayName || user().email || '' : ''),

    async signIn() {
      const provider = new sdk.GoogleAuthProvider();
      provider.setCustomParameters({prompt: 'select_account'});
      try {
        await sdk.signInWithPopup(auth, provider);
        return 'popup';
      } catch (error) {
        if (error?.code !== 'auth/popup-blocked' && error?.code !== 'auth/operation-not-supported-in-this-environment') throw error;
        await sdk.signInWithRedirect(auth, provider);
        return 'redirect';
      }
    },

    signOut: () => sdk.signOut(auth),

    // --- Quests (organizer only; firestore.rules check the shape, public/quest/format.js the meaning) ---
    async listQuests() {
      const snap = await sdk.getDocs(sdk.collection(db, 'quests'));
      return snap.docs.map(d => {
        const q = d.data();
        return {
          id: d.id, title: q.title || '', status: q.status,
          tasks: Array.isArray(q.nodes) ? q.nodes.filter(n => n?.type === 'task').length : 0,
          updatedAt: q.updatedAt?.toMillis?.() ?? 0,
        };
      }).sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async loadQuest(id) {
      const snap = await sdk.getDocFromServer(sdk.doc(db, 'quests', id));
      if (!snap.exists()) return null;
      const {ownerUid, updatedAt, ...quest} = snap.data();
      return questFromStore(quest);
    },

    async saveQuest(quest) {
      const uid = user()?.uid;
      if (!uid) throw cloudError('auth/not-signed-in', 'not signed in');
      // JSON round trip drops `undefined` (a task without a point yet), which Firestore refuses.
      // Arrays inside arrays (a contour's points) are wrapped: Firestore refuses them (public/quest/store.js).
      // Blockly blocks go as one JSON string: Firestore refuses nesting deeper than 20 levels (store.js).
      const data = questToStore(quest);
      await sdk.setDoc(sdk.doc(db, 'quests', quest.id), {...data, ownerUid: uid, updatedAt: sdk.serverTimestamp()});
    },

    // The quest and its lab report (owner 2026-11-28). The report may be missing — that is fine.
    async deleteQuest(id) {
      await sdk.deleteDoc(sdk.doc(db, 'quests', id));
      await sdk.deleteDoc(sdk.doc(db, 'labRuns', id)).catch(() => {});
    },

    // The scenarist's read-only link (owner 2026-12-05): the lab report as text under a secret id (public/lab/share.js).
    async saveShared(token, questId, title, text) {
      const uid = user()?.uid;
      if (!uid || !SHARE_RE.test(token || '')) return;
      const at = new Date().toISOString();
      await sdk.setDoc(sdk.doc(db, 'shared', shareDocId(token, questId)), {questId, title: String(title || '').slice(0, 120),
        text: String(text).slice(0, 800000), at, ownerUid: uid, updatedAt: sdk.serverTimestamp()});
      const index = await sdk.getDoc(sdk.doc(db, 'shared', token)).catch(() => null);
      const quests = withShared(index?.exists() ? index.data().quests : [], {questId, title: String(title || '').slice(0, 120), at, url: shareUrl(token, questId)});
      await sdk.setDoc(sdk.doc(db, 'shared', token), {quests, at, ownerUid: uid, updatedAt: sdk.serverTimestamp()});
    },

    // K5 library of recipes (owner 2026-11-30): shared by all the organizer's quests; a quest keeps its own copy.
    async listRecipes() {
      const snap = await sdk.getDocs(sdk.collection(db, 'library'));
      return snap.docs.map(d => { const {ownerUid, updatedAt, ...r} = d.data(); return recipeFromStore(r); });
    },
    async saveRecipe(recipe) {
      const uid = user()?.uid;
      if (!uid) throw cloudError('auth/not-signed-in', 'not signed in');
      const data = recipeToStore(recipe);
      await sdk.setDoc(sdk.doc(db, 'library', recipe.id), {...data, ownerUid: uid, updatedAt: sdk.serverTimestamp()});
    },
    async deleteRecipe(id) {
      await sdk.deleteDoc(sdk.doc(db, 'library', id));
    },

    // Lab run report (no coordinates): one document per quest, overwritten; read by the developer's cloud reader.
    async saveLabRun(questId, title, report) {
      const uid = user()?.uid;
      if (!uid) throw cloudError('auth/not-signed-in', 'not signed in');
      await sdk.setDoc(sdk.doc(db, 'labRuns', questId), {questId, title: String(title || '').slice(0, 120),
        report: toStore(JSON.parse(JSON.stringify(report))), ownerUid: uid, updatedAt: sdk.serverTimestamp()});
    },

    // Field report of a playthrough (D-089): one document per playthrough, overwritten with the whole report; any signed-in
    // player writes only their own (firestore.rules), only the read-only reader reads (private repo quest-game-reports).
    // D-110: the organizer's «🧪 Тестировщики» — the newest field reports (their layouts) first
    async listTestReports(n = 30) {
      const snap = await sdk.getDocs(sdk.query(sdk.collection(db, 'testReports'), sdk.orderBy('updatedAt', 'desc'), sdk.limit(n)));
      return snap.docs.map(d => { const x = d.data(); return {id: d.id, title: x.title, name: x.name, version: x.version, questId: x.questId, startedAt: x.startedAt,
        updatedAt: x.updatedAt?.toMillis?.() ?? 0, layout: x.layout || null}; });
    },
    async saveTestReport(id, data) {
      const uid = user()?.uid;
      if (!uid) throw cloudError('auth/not-signed-in', 'not signed in');
      await sdk.setDoc(sdk.doc(db, 'testReports', id), {...data, uid, updatedAt: sdk.serverTimestamp()});
    },

    // --- Stage 5a: the live party in Realtime Database (database.rules.json; the owner pastes it in the console) -------
    // Players come in without Google: an anonymous account and a nickname (as in Trip Group).
    uid: () => user()?.uid ?? null,
    async ensureUser() { if (!user()) await sdk.signInAnonymously(auth); return user().uid; },
    party: partyApi(() => (rtdb ??= sdk.rt.getDatabase(app, config.databaseURL || RTDB_URL)), sdk.rt, () => user()?.uid),

    // Organizer = the account written in the console-only document access/owner. The page cannot read that
    // document; it asks the server for the organizer-only quest list instead. Server reads only: a cached answer is
    // not checked by the rules (lesson from Radar Fox b0041). permission-denied = not an organizer.
    async isOrganizer() {
      if (!google() || !user()?.emailVerified) return false;
      try {
        await sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'quests'), sdk.limit(1)));
        return true;
      } catch (error) {
        if (error?.code === 'permission-denied') return false;
        throw error;
      }
    },
  };
}

// --- the party (stage 5a). Paths: parties/<CODE>/{meta, quest, mem/<uid>, pos/<uid>, ping/<id>, seen/<ping>/<uid>} ----
export const PARTY_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
export function newPartyCode(rnd = Math.random) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({length: 6}, () => abc[Math.floor(rnd() * abc.length)]).join('');
}
function partyApi(db, rt, uid) {
  const at = path => rt.ref(db(), path);
  return {
    /** The organizer starts a party of a quest: a code; the quest goes with it (players cannot read Firestore). */
    async create(quest, teams = 2) {
      const me = uid();
      if (!me) throw cloudError('auth/not-signed-in', 'not signed in');
      for (let i = 0; i < 5; i++) {
        const code = newPartyCode();
        const taken = await rt.get(at(`parties/${code}/meta`)).then(s => s.exists()).catch(() => false);
        if (taken) continue;
        await rt.set(at(`parties/${code}/meta`), {owner: me, questId: quest.id, title: String(quest.title || '').slice(0, 120), created: Date.now(), open: true, teams});
        await rt.set(at(`parties/${code}/quest`), JSON.stringify(stamped(quest))); // with its revision (owner 2026-12-14)
        return code;
      }
      throw cloudError('party/no-code', 'no free code');
    },
    async setOpen(code, open) { await rt.set(at(`parties/${code}/meta/open`), Boolean(open)); },
    /** Sends the scenario into a running game (players take it at their next load or «Начать заново»); → its stamp. */
    async republish(code, quest) { const q = stamped(quest); await rt.set(at(`parties/${code}/quest`), JSON.stringify(q)); return q.publish; },
    /** {meta, quest} or null. */
    async read(code) {
      const [m, q] = await Promise.all([rt.get(at(`parties/${code}/meta`)), rt.get(at(`parties/${code}/quest`))]);
      if (!m.exists()) return null;
      const {quest, publish} = unstamp(q.exists() ? JSON.parse(q.val()) : null);
      return {meta: m.val(), quest, publish}; // publish: {rev, at} — which version of the scenario this game plays
    },
    async join(code, name, team) {
      await rt.set(at(`parties/${code}/mem/${uid()}`), {name: String(name).trim().slice(0, 24), team, t: Date.now()});
    },
    async position(code, fix) {
      await rt.set(at(`parties/${code}/pos/${uid()}`), {lat: fix.lat, lng: fix.lon, acc: Math.round(fix.accuracy || 0), t: Date.now()});
    },
    async ping(code, {team, kind, lat, lon}) {
      await rt.push(at(`parties/${code}/ping`), {by: uid(), team, kind, lat, lng: lon, t: Date.now()});
    },
    async see(code, pingId) { await rt.set(at(`parties/${code}/seen/${pingId}/${uid()}`), true); },
    // «× убрать» (owner 2026-12-11): the author takes his ping back (database.rules.json: only his own)
    async unping(code, pingId) { await rt.remove(at(`parties/${code}/ping/${pingId}`)); },
    /** Live: cb({mem, pos, ping, seen}) on every change; returns stop(). */
    watch(code, cb) {
      const now = {mem: {}, pos: {}, ping: {}, seen: {}};
      const stops = ['mem', 'pos', 'ping', 'seen'].map(k => rt.onValue(at(`parties/${code}/${k}`), s => { now[k] = s.val() || {}; cb({...now}); }, () => {}));
      return () => stops.forEach(f => f());
    },
  };
}

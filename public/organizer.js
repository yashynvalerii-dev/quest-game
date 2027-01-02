// Organizer screen: Google sign-in, the organizer check (G1 step 2.2) and the list of quests (step 2.3).
// The constructor itself lives in constructor.js and opens at #edit/<quest id>.
import {t} from './i18n.js';
import {sharedCloud} from './cloud.js';
import {record, errorData} from './diagnostics.js';
import {createQuest} from './quest/edit.js';
import {openImport} from './import.js';
import {openCatalog} from './catalog.js';
import {openTesters, testersCount} from './testers.js';
import {loadLeaflet} from './constructor.js';
import {removeQuest, canDelete} from './quest/remove.js';
import {renderPlan} from './plan.js';

// state: loading | signed-out | signing | checking | organizer | not-organizer | error | offline | unavailable
/** Owner 2027-01-01: «Подключение…» hung for good. The sign-in service gets this long, then a plain error and a retry. */
export const CONNECT_WAIT_MS = 20000;
export function organizerView(root, {createCloudImpl = sharedCloud, online = () => navigator.onLine, waitMs = CONNECT_WAIT_MS} = {}) {
  const el = {
    status: root.querySelector('[data-org="status"]'),
    signin: root.querySelector('[data-org="signin"]'),
    signout: root.querySelector('[data-org="signout"]'),
    quests: root.querySelector('[data-org="quests"]'),
    list: root.querySelector('[data-org="list"]'),
    create: root.querySelector('[data-org="create"]'),
    import: root.querySelector('[data-org="import"]'),
    catalog: root.querySelector('[data-org="catalog"]'),
    testers: root.querySelector('[data-org="testers"]'),
    testersCount: root.querySelector('[data-org="testers_count"]'),
  };
  const planList = root.querySelector('[data-org="plan"]');
  if (planList) renderPlan(planList);
  let cloud = null;
  let loading = null;
  let state = 'loading';
  let note = '';

  function render() {
    const name = cloud?.displayName() || '';
    const lines = {
      loading: t('org.loading'),
      'signed-out': note,
      signing: t('org.signing'),
      checking: t('org.checking'),
      organizer: t('org.welcome', name),
      'not-organizer': `${t('org.welcome', name)} ${t('org.not-organizer')}`,
      error: note,
      offline: t('org.offline'),
      unavailable: t('org.unavailable'),
    };
    el.status.textContent = lines[state] ?? '';
    el.status.dataset.state = state;
    // no cloud after an error: the same button tries to connect again
    el.signin.hidden = !['signed-out', 'error'].includes(state) || (!cloud && state !== 'error');
    el.signin.disabled = false;
    el.signin.textContent = cloud ? t('org.signin') : t('org.retry');
    el.signout.hidden = !['organizer', 'not-organizer'].includes(state);
    if (el.quests) el.quests.hidden = state !== 'organizer';
    // D-110: how many tester reports changed since the window was last opened
    if (state === 'organizer' && el.testersCount && cloud?.listTestReports) testersCount(cloud).then(n => { el.testersCount.textContent = String(n); el.testersCount.hidden = !n; });
    root.dataset.state = state;
  }

  async function showQuests() {
    if (!el.list) return;
    el.list.textContent = t('org.quests.loading');
    try {
      const quests = await cloud.listQuests();
      el.list.textContent = '';
      if (!quests.length) { el.list.textContent = t('org.quests.empty'); return; }
      for (const q of quests) {
        const row = document.createElement('div');
        row.className = 'quest-line';
        const a = document.createElement('a');
        a.className = 'quest-row';
        a.href = `#edit/${q.id}`;
        const title = document.createElement('b');
        title.textContent = q.title || t('org.quests.untitled');
        const meta = document.createElement('span');
        meta.textContent = `${t(`status.${q.status}`)} · ${t('org.quests.tasks', q.tasks)}`;
        a.append(title, meta);
        const lab = document.createElement('a');
        lab.className = 'quest-lab';
        lab.href = `#lab/${q.id}`;
        lab.textContent = t('org.lab');
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'quest-del';
        del.textContent = t('del.button');
        del.title = canDelete(q) ? t('del.button.hint') : t('del.active');
        del.disabled = !canDelete(q);
        del.addEventListener('click', async () => { if (await removeQuest(cloud, q)) showQuests(); });
        row.append(a, lab, del);
        el.list.append(row);
      }
    } catch (error) { fail('quests.list', error); }
  }

  function set(next, text = '') { state = next; note = text; render(); }

  function fail(where, error) {
    record(where, errorData(error));
    set('error', t('org.error', error?.code || error?.message || 'unknown'));
  }

  async function check() {
    if (!cloud.signedIn()) { set('signed-out'); return; }
    set('checking');
    try {
      const organizer = await cloud.isOrganizer();
      set(organizer ? 'organizer' : 'not-organizer');
      if (organizer) await showQuests();
    } catch (error) { fail('organizer.check', error); }
  }

  // Load the SDK when the screen opens, so the click can open the Google popup immediately (else it is blocked).
  async function open() {
    render();
    if (cloud) { await check(); return; }
    if (!online()) { set('offline'); return; }
    loading ??= (async () => {
      try {
        let timer;
        cloud = await Promise.race([createCloudImpl(), new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timeout'), {code: 'connect/timeout'})), waitMs); })])
          .finally(() => clearTimeout(timer));
        if (cloud.redirectError) record('signin.redirect', errorData(cloud.redirectError));
        await check();
      } catch (error) {
        record('cloud.load', errorData(error));
        set(String(error?.code || '').startsWith('config/') ? 'unavailable' : 'error', error?.code === 'connect/timeout' ? t('org.timeout') : t('org.error', error?.code || 'load'));
      } finally {
        loading = null;
      }
    })();
    await loading;
  }

  el.signin.addEventListener('click', async () => {
    if (!cloud) { set('loading'); await open(); return; }
    set('signing');
    try {
      const how = await cloud.signIn(); // popup straight from the click
      if (how === 'popup') await check();
    } catch (error) {
      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
        set('signed-out', t('org.cancelled'));
      } else fail('signin', error);
    }
  });

  el.create?.addEventListener('click', async () => {
    el.create.disabled = true;
    try {
      const quest = createQuest(t('org.quests.new-title'));
      await cloud.saveQuest(quest);
      location.hash = `#edit/${quest.id}`;
    } catch (error) { fail('quests.create', error); } finally { el.create.disabled = false; }
  });

  el.catalog?.addEventListener('click', () => {
    if (cloud && state === 'organizer') openCatalog({cloud, onSaved: id => { location.hash = `#edit/${id}`; }});
  });
  el.testers?.addEventListener('click', () => {
    if (cloud && state === 'organizer') { openTesters({cloud, leaflet: loadLeaflet}); if (el.testersCount) el.testersCount.hidden = true; }
  });
  el.import?.addEventListener('click', () => {
    if (cloud && state === 'organizer') openImport({cloud, onSaved: id => { location.hash = `#edit/${id}`; }});
  });

  el.signout.addEventListener('click', async () => {
    try { await cloud.signOut(); set('signed-out'); } catch (error) { fail('signout', error); }
  });

  // For the constructor screen: the cloud, once the organizer is confirmed (null otherwise).
  async function ensure() {
    await open();
    return state === 'organizer' ? cloud : null;
  }

  return {open, ensure, get state() { return state; }};
}

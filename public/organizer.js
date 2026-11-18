// Organizer screen, G1 step 2.2: Google sign-in and the organizer check.
// The constructor itself arrives in step 2.3; here the organizer only learns that the door opens for them.
import {t} from './i18n.js';
import {createCloud} from './cloud.js';
import {record, errorData} from './diagnostics.js';

// state: loading | signed-out | signing | checking | organizer | not-organizer | error | offline | unavailable
export function organizerView(root, {createCloudImpl = createCloud, online = () => navigator.onLine} = {}) {
  const el = {
    status: root.querySelector('[data-org="status"]'),
    signin: root.querySelector('[data-org="signin"]'),
    signout: root.querySelector('[data-org="signout"]'),
  };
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
      organizer: `${t('org.welcome', name)} ${t('org.is-organizer')}`,
      'not-organizer': `${t('org.welcome', name)} ${t('org.not-organizer')}`,
      error: note,
      offline: t('org.offline'),
      unavailable: t('org.unavailable'),
    };
    el.status.textContent = lines[state] ?? '';
    el.status.dataset.state = state;
    el.signin.hidden = !['signed-out', 'error'].includes(state) || !cloud;
    el.signin.disabled = !cloud;
    el.signout.hidden = !['organizer', 'not-organizer'].includes(state);
    root.dataset.state = state;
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
      set((await cloud.isOrganizer()) ? 'organizer' : 'not-organizer');
    } catch (error) { fail('organizer.check', error); }
  }

  // Load the SDK when the screen opens, so the click can open the Google popup immediately (else it is blocked).
  async function open() {
    render();
    if (cloud) { await check(); return; }
    if (!online()) { set('offline'); return; }
    loading ??= (async () => {
      try {
        cloud = await createCloudImpl();
        if (cloud.redirectError) record('signin.redirect', errorData(cloud.redirectError));
        await check();
      } catch (error) {
        record('cloud.load', errorData(error));
        set(String(error?.code || '').startsWith('config/') ? 'unavailable' : 'error', t('org.error', error?.code || 'load'));
      } finally {
        loading = null;
      }
    })();
    await loading;
  }

  el.signin.addEventListener('click', async () => {
    if (!cloud) return;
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

  el.signout.addEventListener('click', async () => {
    try { await cloud.signOut(); set('signed-out'); } catch (error) { fail('signout', error); }
  });

  return {open, get state() { return state; }};
}

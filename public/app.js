// Quest Game — app entry: screens by URL hash (#organizer), version footer, offline hint, service worker.
import {displayVersion} from './version.js';
import {t, translateDom} from './i18n.js';
import {organizerView} from './organizer.js';
import {constructorView} from './constructor.js';

const screens = {
  home: document.getElementById('home'),
  organizer: document.getElementById('organizer'),
  editor: document.getElementById('editor'),
};
let organizer = null;
let editor = null;

// #organizer — sign-in and quest list; #edit/<quest id> — the constructor (made for a computer).
function route() {
  const hash = location.hash;
  const edit = hash.match(/^#edit\/([a-z0-9_-]{1,40})$/);
  const name = edit ? 'editor' : hash === '#organizer' ? 'organizer' : 'home';
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  document.body.classList.toggle('is-editor', name === 'editor');
  organizer ??= organizerView(screens.organizer);
  if (name !== 'editor') editor?.close();
  if (name === 'organizer') organizer.open();
  if (name === 'editor') {
    editor ??= constructorView(screens.editor, {ensureCloud: () => organizer.ensure()});
    editor.open(edit[1]);
  }
}

// Unsaved constructor changes are written before the page goes away.
window.addEventListener('pagehide', () => editor?.flush());

function render() {
  translateDom(document);
  document.getElementById('version').textContent = t('footer.version', displayVersion);
  const offline = document.getElementById('offline');
  const update = () => { offline.hidden = navigator.onLine; };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/service-worker.js');
  } catch (error) {
    console.warn('Service worker registration failed:', error);
  }
}

render();
window.addEventListener('hashchange', route);
route();
registerServiceWorker();

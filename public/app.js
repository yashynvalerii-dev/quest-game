// Quest Game — app entry: screens by URL hash (#organizer), version footer, offline hint, service worker.
import {displayVersion} from './version.js';
import {t, translateDom} from './i18n.js';
import {organizerView} from './organizer.js';

const screens = {
  home: document.getElementById('home'),
  organizer: document.getElementById('organizer'),
};
let organizer = null;

function route() {
  const name = location.hash === '#organizer' ? 'organizer' : 'home';
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  if (name === 'organizer') {
    organizer ??= organizerView(screens.organizer);
    organizer.open();
  }
}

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

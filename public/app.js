// Quest Game — app entry. Step 1 (G1): skeleton page, version, offline hint, service worker.
import {displayVersion} from './version.js';
import {t, translateDom} from './i18n.js';

function render() {
  translateDom(document);
  document.getElementById('stage').textContent = t('home.stage');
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
registerServiceWorker();

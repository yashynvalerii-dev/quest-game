// Quest Game — app entry: screens by URL hash (#organizer), version footer, offline hint, service worker.
import {displayVersion} from './version.js';
import {t, translateDom} from './i18n.js';
import {organizerView} from './organizer.js';
import {constructorView, loadLeaflet, loadGeoman} from './constructor.js';
import {helpView} from './help.js';
import {labView} from './lab/lab.js';
import {scriptEditorView} from './editor/editor.js';
import {playView} from './play.js';
import {watchForUpdates, applyUpdate, quietReload} from './offline/update.js';
import {lastGame} from './player/last-game.js';

const screens = {
  home: document.getElementById('home'),
  organizer: document.getElementById('organizer'),
  editor: document.getElementById('editor'),
  help: document.getElementById('help'),
  lab: document.getElementById('lab'),
  script: document.getElementById('script'),
  play: document.getElementById('play'),
};
let organizer = null;
let editor = null;
let lab = null;
let scriptEditor = null;
let help = null;
let play = null;

// #organizer — sign-in and quest list; #edit/<quest id> — the constructor (made for a computer);
// #lab — the test lab with the demo quest, #lab/<quest id> — the lab with an organizer's quest.
function route() {
  const hash = location.hash;
  const edit = hash.match(/^#edit\/([a-z0-9_-]{1,40})(?:\/(logic|code))?$/);
  const labMatch = hash.match(/^#lab(?:\/([a-z0-9_-]{1,40}))?$/);
  const scriptMatch = hash.match(/^#script(?:\/([a-z0-9_-]{1,40}))?$/); // the block editor (docs/SCENARIO_LANGUAGE.md)
  // a quest's blocks live in the studio now (#edit/<id>/logic); #script stays the demo editor without sign-in
  if (scriptMatch?.[1]) { location.replace(`#edit/${scriptMatch[1]}/logic`); return; }
  const playMatch = hash.match(/^#play(?:\/([A-Za-z0-9]{1,8}))?$/); // stage 5a: a player's phone joins a party
  const helpMatch = hash.match(/^#help(?:\/([a-z0-9-]{1,40}))?$/); // «Справочник» (public/help.js)
  const name = playMatch ? 'play' : edit ? 'editor' : labMatch ? 'lab' : scriptMatch ? 'script' : helpMatch ? 'help' : hash === '#organizer' ? 'organizer' : 'home';
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  document.body.classList.toggle('is-editor', name === 'editor' || name === 'lab' || name === 'script');
  // the player's phone (owner 2026-12-06): the game takes the whole screen — no site header, no footer, no page scroll
  document.body.classList.toggle('is-play', name === 'play');
  organizer ??= organizerView(screens.organizer);
  if (name !== 'editor') editor?.close();
  if (name !== 'lab') lab?.close();
  if (name !== 'script') scriptEditor?.close();
  if (name !== 'play') play?.close();
  if (name === 'play') { play ??= playView(screens.play, {leaflet: loadLeaflet, geoman: loadGeoman}); play.open(playMatch[1] || ''); }
  if (name === 'script') {
    scriptEditor ??= scriptEditorView(screens.script, {ensureCloud: () => organizer.ensure(), leaflet: loadLeaflet});
    scriptEditor.open(scriptMatch[1] || null);
  }
  if (name === 'lab') {
    lab ??= labView(screens.lab, {ensureCloud: () => organizer.ensure(), leaflet: loadLeaflet});
    // the demo lab works without sign-in; the run report reaches the developer only for the signed-in organizer
    lab.open(labMatch[1] || null);
  }
  if (name === 'home') paintHome();
  if (name === 'organizer') organizer.open();
  if (name === 'help') { help ??= helpView(screens.help); help.show(helpMatch[1] || null); }
  if (name === 'editor') {
    editor ??= constructorView(screens.editor, {ensureCloud: () => organizer.ensure()});
    editor.open(edit[1], {tab: edit[2] || 'map'});
  }
}

// The start page (owner 2026-12-22): the last game of this phone comes first — «Продолжить игру», like a game's main menu,
// so the player who landed here (the installed app's start, «Назад» from a game) sees the way back.
function paintHome() {
  const last = lastGame(globalThis.localStorage);
  const card = screens.home.querySelector('[data-home="continue"]');
  card.hidden = !last;
  if (!last) return;
  card.href = `#play/${last.code}`;
  card.querySelector('[data-home="continue-title"]').textContent = t('home.continue.title');
  card.querySelector('[data-home="continue-text"]').textContent = t('home.continue.text', last.title || last.code, last.code);
}

// Unsaved constructor changes are written before the page goes away.
window.addEventListener('pagehide', () => { editor?.flush(); lab?.flush(); });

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
// Self-update (owner 2026-12-14; Radar Fox b0038 + «apply at a safe point»): outside a game — reload by itself (the
// editor saves first); in a street game or the lab — a bar «Доступна новая версия», applied by the player's tap or at
// «Начать заново» (the game is saved and continues after the reload).
const loadedAt = Date.now();
let touched = false;
for (const k of ['pointerdown', 'keydown']) window.addEventListener(k, () => { touched = true; }, {once: true, capture: true});
watchForUpdates({onReady: async () => {
  const name = location.hash.startsWith('#play') ? 'play' : location.hash.startsWith('#lab') ? 'lab' : location.hash.startsWith('#edit') ? 'editor' : 'other';
  if ((name === 'play' && play?.inGame) || name === 'lab') { showUpdateBar(); return; }
  // the person is already at work (a dialog, a tap): never pull the page from under his hand — the bar waits
  if (!quietReload({loadedAt, now: Date.now(), touched, dialogOpen: Boolean(document.querySelector('dialog[open]'))})) { showUpdateBar('update.ready.page'); return; }
  if (name === 'editor') await editor?.flush?.().catch?.(() => {});
  applyUpdate();
}});
function showUpdateBar(words = 'update.ready') {
  if (document.querySelector('.qg-update-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'qg-update-bar';
  bar.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = t(words);
  const go = document.createElement('button');
  go.type = 'button'; go.className = 'button primary'; go.textContent = t('update.apply');
  go.onclick = async () => { go.disabled = true; if (location.hash.startsWith('#edit')) await editor?.flush?.().catch?.(() => {}); applyUpdate(); };
  bar.append(text, go);
  document.body.append(bar);
}

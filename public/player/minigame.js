// A mini-game over the player's screen (D-024): the page of its library in a frame (same site), the title, the rules
// and «Сдаться». The screen keeps this element when it redraws (the lab redraws the phone twice a second): a frame
// taken out of the page would restart its puzzle. The screen only reports: solved / gave up / the progress
// (saved when the app goes to the background, so the puzzle comes back where it was).
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {minigameUrl} from '../engine/minigames.js';

const live = new WeakMap(); // screen root → the open mini-game

/** Show / keep / remove the mini-game of the view in the screen root. act(event) reports to the game. */
export function syncMinigame(root, mini, act) {
  const cur = live.get(root);
  const key = mini ? `${mini.name}|${mini.kind}|${mini.params}|${mini.seed}|${mini.title ?? ''}|${mini.rules ?? ''}|${JSON.stringify(mini.colours ?? null)}` : null;
  if (cur && cur.key === key) return;
  cur?.close();
  live.delete(root);
  if (!mini) return;
  const url = minigameUrl(mini);
  if (!url) return;
  let latest = null, sent = mini.save ?? null, done = false;
  // the scenarist's title and rules (D-050), else the kind's own
  const title = mini.title || t(`mini.${mini.kind}`), rules = mini.rules || t(`mini.${mini.kind}.help`);
  const frame = h('iframe', {class: 'ph-mini-frame', src: new URL(url, new URL('../', import.meta.url)).href, title});
  const state = h('span', {class: 'ph-mini-state'}, t('play.mini.loading'));
  const giveUp = h('button', {type: 'button', class: 'button', onclick: () => { if (done) return; done = true; act({type: 'minigame-end', name: mini.name, result: 'gaveup'}); }}, t('play.mini.giveup'));
  const el = h('div', {class: 'ph-mini', role: 'dialog', 'aria-label': title},
    h('div', {class: 'ph-mini-head'}, h('b', {}, title), state),
    h('p', {class: 'ph-mini-help'}, rules),
    frame,
    h('div', {class: 'ph-mini-foot'}, giveUp));
  const flush = () => { if (!done && latest !== null && latest !== sent) { sent = latest; act({type: 'minigame-save', name: mini.name, save: latest}); } };
  const onMessage = e => {
    if (e.source !== frame.contentWindow || e.origin !== location.origin || e.data?.qg !== 'minigame') return;
    if (e.data.type === 'ready') {
      state.textContent = '';
      if (mini.save) frame.contentWindow.postMessage({qg: 'minigame', type: 'load', save: mini.save}, location.origin);
    } else if (e.data.type === 'save' && typeof e.data.save === 'string') latest = e.data.save;
    else if (e.data.type === 'status' && e.data.status === 1 && !done) {
      done = true;
      state.textContent = t('play.mini.solved');
      el.classList.add('is-solved');
      setTimeout(() => act({type: 'minigame-end', name: mini.name, result: 'solved'}), 1200); // let the puzzle flash
    }
  };
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  window.addEventListener('message', onMessage);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);
  if (mini.colours?.bg) frame.style.background = mini.colours.bg;
  root.append(el);
  live.set(root, {key, close() {
    window.removeEventListener('message', onMessage);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
    el.remove();
  }});
}

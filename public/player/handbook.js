// The player's handbook on the phone (D-073): sections, a topic, search, «← назад»; offline (texts are in the app).
// Opened from the «?» of the status line, the gear of the map, and «?» next to some elements (a `qg-help` event with
// the topic bubbles up to the screen root). It sits over the screen and survives the screen's redraws.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {HELP_SECTIONS, searchHelp, sectionOf} from './help.js';

/** Open (or move) the handbook in the screen root, at a topic or at the contents. */
export function openHandbook(root, topic = null) {
  root.querySelector(':scope > .ph-help')?.remove();
  const trail = []; // «← назад»: where the player came from
  const box = h('div', {class: 'ph-help', role: 'dialog', 'aria-label': t('phelp.title')});
  const close = () => box.remove();
  const go = (where, push = true) => { if (push) trail.push(cur); cur = where; draw(); };
  let cur = topic ? {topic} : {home: true};
  const search = h('input', {type: 'search', class: 'ph-help-search', placeholder: t('phelp.search'), 'aria-label': t('phelp.search'),
    oninput: () => { cur = search.value.trim() ? {query: search.value} : {home: true}; draw(false); }});
  const page = h('div', {class: 'ph-help-page'});
  const link = k => h('button', {type: 'button', class: 'ph-help-link', onclick: () => go({topic: k})}, t(`phelp.${k}.title`));
  function draw(clearSearch = true) {
    if (clearSearch && !cur.query) search.value = '';
    if (cur.topic) {
      const sec = sectionOf(cur.topic);
      page.replaceChildren(h('small', {}, t(`phelp.sec.${sec}`)), h('h3', {}, t(`phelp.${cur.topic}.title`)), h('p', {}, t(`phelp.${cur.topic}.text`)),
        h('div', {class: 'ph-help-more'}, h('small', {}, t('phelp.more')), ...HELP_SECTIONS.find(s => s.id === sec).topics.filter(k => k !== cur.topic).map(link)));
    } else if (cur.query) {
      const found = searchHelp(cur.query, t);
      page.replaceChildren(found.length ? h('div', {class: 'ph-help-list'}, found.map(link)) : h('p', {class: 'ph-empty'}, t('phelp.nothing')));
    } else {
      page.replaceChildren(...HELP_SECTIONS.map(s => h('details', {class: 'ph-help-sec'}, h('summary', {}, t(`phelp.sec.${s.id}`)), h('div', {class: 'ph-help-list'}, s.topics.map(link)))),
        // the build for playtest reports (D-103: out of the status line when the quest names a device)
        root.dataset.build ? h('p', {class: 'ph-help-build'}, h('small', {}, t('play.build', root.dataset.build))) : '');
    }
    back.hidden = !trail.length;
    page.scrollTop = 0;
  }
  const back = h('button', {type: 'button', class: 'button', onclick: () => { cur = trail.pop() || {home: true}; draw(); }}, t('phelp.back'));
  box.append(h('div', {class: 'ph-help-head'}, back, h('b', {}, t('phelp.title')), h('button', {type: 'button', class: 'button', onclick: close}, t('phelp.close'))), search, page);
  root.append(box);
  draw();
  return box;
}

/** A «?» next to an element: opens the handbook at its topic (the event bubbles to the screen root). */
export function helpButton(topic) {
  return h('button', {type: 'button', class: 'ph-help-q', 'aria-label': t('phelp.about', t(`phelp.${topic}.title`)), 'data-help': topic,
    onclick: e => { e.stopPropagation(); e.currentTarget.dispatchEvent(new CustomEvent('qg-help', {bubbles: true, detail: {topic}})); }}, '?');
}

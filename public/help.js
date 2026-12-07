// «Справочник» (owner 2026-11-30): a «?» next to the studio's fields — hover / focus shows a short tip, a click opens
// the full description with an example on the help page (#help/<topic>, a new tab: the work stays open).
// Texts: public/locales/ru-help.js. Tests: tests/help.test.mjs.
import {h} from './ui/h.js';
import {t} from './i18n.js';
import {HELP, HELP_GROUPS} from './locales/ru-help.js';

const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The studio's label texts → help topics (labels are locale keys; the screen shows their texts). */
export function helpIndex(tr = t) {
  const map = new Map();
  for (const [topic, e] of Object.entries(HELP)) for (const key of e.labels || []) map.set(norm(tr(key)), topic);
  return map;
}

/** The topic of a label text: the same text, or a label that starts with a known text (checkbox labels, «…:»). */
export function topicOf(text, index = helpIndex()) {
  const n = norm(text).replace(/[:*]$/, '');
  if (!n) return null;
  if (index.has(n)) return index.get(n);
  for (const [k, topic] of index) if (k.length >= 6 && n.startsWith(k)) return topic;
  return null;
}

export function helpButton(topic) {
  const e = HELP[topic];
  if (!e) return null;
  return h('a', {class: 'help-q', href: `#help/${topic}`, target: '_blank', rel: 'noopener', 'data-tip': e.short,
    'aria-label': t('help.open', e.title), onclick: ev => ev.stopPropagation()}, '?');
}

// One floating tip for every «?»: placed under (or above) the sign and kept inside the window — never cut by a panel
let tip = null;
function showTip(el) {
  const text = el.getAttribute('data-tip');
  if (!text) return;
  tip ??= Object.assign(document.createElement('div'), {className: 'help-tip', role: 'tooltip'});
  tip.textContent = text;
  document.body.append(tip);
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const below = r.bottom + 6 + hgt <= window.innerHeight - 8;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(below ? r.bottom + 6 : r.top - 6 - hgt)}px`;
}
const hideTip = () => tip?.remove();
if (typeof document !== 'undefined') {
  document.addEventListener('mouseover', e => { const q = e.target.closest?.('.help-q'); if (q) showTip(q); });
  document.addEventListener('mouseout', e => { if (e.target.closest?.('.help-q')) hideTip(); });
  document.addEventListener('focusin', e => { const q = e.target.closest?.('.help-q'); if (q) showTip(q); });
  document.addEventListener('focusout', e => { if (e.target.closest?.('.help-q')) hideTip(); });
  document.addEventListener('scroll', hideTip, true);
}

let cached = null;
/** Add «?» to every known field label inside root (after each redraw of a panel). */
export function decorateHelp(root) {
  if (!root) return;
  cached ??= helpIndex();
  const targets = root.querySelectorAll('.ed-field > span:first-child, .ed-props h2, .ed-props h3, .ed-props legend, label.ed-check');
  for (const el of targets) {
    if (el.querySelector(':scope > .help-q') || el.nextElementSibling?.classList?.contains('help-q')) continue;
    const text = el.matches('label.ed-check') ? el.textContent : el.firstChild?.textContent ?? el.textContent;
    const topic = topicOf(text, cached);
    const btn = topic && helpButton(topic);
    if (btn) el.append(' ', btn);
  }
}

/** The help page: groups and topics, a filter, the asked topic opened and highlighted. */
export function helpView(root) {
  let filter = '';
  function render(topic) {
    root.textContent = '';
    const list = h('div', {class: 'help-list'});
    const q = norm(filter);
    for (const [group, title] of HELP_GROUPS) {
      const items = Object.entries(HELP).filter(([, e]) => e.group === group)
        .filter(([, e]) => !q || norm(`${e.title} ${e.short} ${e.body.join(' ')} ${e.example}`).includes(q));
      if (!items.length) continue;
      list.append(h('h2', {}, title), ...items.map(([id, e]) => h('section', {class: `help-topic${id === topic ? ' is-on' : ''}`, id: `help-${id}`},
        h('h3', {}, e.title, ' ', h('a', {class: 'help-anchor', href: `#help/${id}`, 'aria-label': t('help.link')}, '#')),
        h('p', {class: 'help-short'}, e.short),
        ...e.body.map(p => h('p', {}, p)),
        h('p', {class: 'help-example'}, h('b', {}, t('help.example')), ' ', e.example))));
    }
    if (!list.children.length) list.append(h('p', {}, t('help.nothing')));
    const search = h('input', {type: 'search', value: filter, placeholder: t('help.search'), 'aria-label': t('help.search'),
      oninput: e => { filter = e.target.value; render(null); search.focus(); }});
    root.append(h('header', {class: 'help-head'}, h('a', {href: '#organizer'}, t('help.back')), h('h1', {}, t('help.title')), search),
      h('p', {class: 'help-lead'}, t('help.lead')), list);
    const el = topic && root.querySelector(`#help-${CSS.escape(topic)}`);
    if (el) setTimeout(() => el.scrollIntoView({block: 'start'}), 0);
  }
  return {show(topic) { render(topic); }};
}

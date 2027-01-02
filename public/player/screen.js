// The player's phone screen: «Сейчас» (what to do now), «Дневник» (everything received), «Рейтинг».
// Owner 2026-11-19: easy access to current information, so nobody asks the organizer about the obvious.
// The same module draws the phone in the lab and (Э3) the real player's screen; it only reads the engine's view
// (public/engine/game.js viewOf) and reports actions — it never changes the game itself.
import {h} from '../ui/h.js';
import {badgeText, quickAnswers, waitingQuestions, nearActions, withoutTitle} from './invites.js';
import {goalsOf, stepsOf, knownDistance, recapOf} from './goals.js';
import {pic, withPic} from '../ui/emoji.js';
import {t} from '../i18n.js';
import {hudShown} from '../engine/hud.js';
import {syncMinigame} from './minigame.js';
import {openHandbook, helpButton} from './handbook.js';
import {displayVersion} from '../version.js';

const fmtTime = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
};
const roundDistance = d => (d < 100 ? Math.round(d / 5) * 5 : Math.round(d / 10) * 10);

/**
 * opts: {view, diary, now, online, queued, onAction(event), tab, onTab(tab), badges?: {tab: count} (D-055), hints?: [tab], hintStyles?: {tab: style}, glow?: {tab: ms}, hintAge?: {tab: ms}, badgeAge?: {tab: ms} (D-067), mapHost?, onMapShown?(), mapTools?, field?: {copy(), download(kind)}}
 * mapHost — the player's map (public/player/map.js) lives in it; given → a «Карта» tab. The map is never rebuilt:
 * while the tab stays open only the status line and the tabs are redrawn (a drag on the map is not interrupted).
 * Re-rendering keeps what the player is typing (inputs carry data-key).
 */
const helpWired = new WeakSet();
export function renderPlayerScreen(root, opts) {
  // D-073: «?» anywhere in the screen (and the gear of the map) opens the handbook at its topic
  if (!helpWired.has(root)) { helpWired.add(root); root.addEventListener('qg-help', e => openHandbook(root, e.detail?.topic || null)); }
  const kept = {};
  let focusKey = null;
  for (const input of root.querySelectorAll('input[data-key]')) {
    kept[input.dataset.key] = input.value;
    if (input === document.activeElement) focusKey = input.dataset.key;
  }
  // The lab redraws the phone twice a second: keep the scroll position of the same tab (else it jumps to the top).
  const prevBody = root.querySelector('.ph-body');
  const scroll = prevBody && prevBody.dataset.tab === (opts.tab || 'now') ? prevBody.scrollTop : 0;
  const {view, tab = 'now'} = opts;
  live = {view, act: ev => opts.onAction?.(ev)}; // the actions inside texts ({hand:…}) act through this render
  // «Поручения» (D-043): the quest log apart from the diary — «что сделать» / «что было» (Witcher 3, Skyrim, WoW)
  const names = [...(opts.mapHost ? ['now', 'map'] : ['now']), ...(view.bag ? ['bag'] : []), ...((view.activities || []).length ? ['quests'] : []), 'diary'];
  const tabs = h('nav', {class: 'ph-tabs', role: 'tablist', style: {gridTemplateColumns: `repeat(${names.length}, 1fr)`}},
    names.map(k => {
      // D-067: the scenario points at a tab — a dot until it is opened; one glow when it appears (continued, not
      // restarted, by the lab's frequent redraws: a negative delay puts the animation where it already is)
      const style = opts.hintStyles?.[k] || 'normal';
      const glow = tab === k || style === 'quiet' ? undefined : opts.glow?.[k];
      const dot = tab !== k && (opts.hints || []).includes(k) && !opts.badges?.[k];
      const age = style === 'quiet' ? undefined : opts.hintAge?.[k];
      return h('button', {type: 'button', role: 'tab', 'aria-selected': String(tab === k),
        class: [tab === k ? 'is-on' : '', glow !== undefined ? 'is-hint-glow' : ''].filter(Boolean).join(' '),
        style: glow !== undefined ? {animationDelay: `${-Math.round(glow)}ms`} : undefined, onclick: () => opts.onTab?.(k)}, t(`play.tab.${k}`),
        // D-055: the invitations not seen yet — a blue counter as an unread chat
        tabBadge(opts.badges?.[k], opts.badgeAge?.[k]),
        // the dot breathes a few seconds from where it is (a new element on every redraw), then stays still
        dot ? h('i', {class: `ph-dot is-${style}${age !== undefined ? ' is-breathe' : ''}`, 'aria-label': t('play.hint'),
          style: age !== undefined ? {animationDelay: `${-Math.round(age)}ms`} : undefined}) : null);
    }));
  // D-103: the quest may name the player's device («ПДА · Сеть Зоны») — then the status line speaks the world's words
  // and the build goes into the handbook («?»); without a name the line stays neutral, the build in sight (owner 2026-12-14)
  const gadget = opts.device || '';
  const build = `${displayVersion}${opts.scenarioRev ? ` · сц. ${opts.scenarioRev}` : ''}`;
  root.dataset.build = build;
  const time = view.startedAt ? fmtTime(opts.now - view.startedAt) : '';
  const status = h('div', {class: `ph-status${gadget ? ' is-pda' : ''}`},
    gadget ? h('span', {class: 'ph-pda'}, h('b', {}, `📟 ${gadget}`), time ? h('small', {}, time) : null)
      : h('span', {}, time ? t('play.time', time) : ''),
    view.points !== null ? h('b', {}, t('play.points', view.points)) : null,
    h('span', {class: 'ph-link'}, h('span', {class: opts.online ? 'ph-online' : 'ph-offline'},
      gadget ? (opts.online ? t('play.signal') : t('play.nosignal', opts.queued || 0)) : (opts.online ? t('play.online') : t('play.offline', opts.queued || 0))),
      gadget ? null : h('small', {class: 'ph-version'}, ` · ${build}`),
      h('button', {type: 'button', class: 'ph-help-q', 'aria-label': t('phelp.title'), onclick: () => openHandbook(root)}, '?')));
  // D-079: the device in hand, unfolded over the screen (a view mode of this screen; the thing stays in hand)
  if (!view.sensor) deviceOpen.delete(root);
  const toggleDevice = () => { if (deviceOpen.has(root)) deviceOpen.delete(root); else deviceOpen.add(root); opts.onRedraw?.(); };
  const hud = hudBar((view.hud || []).filter(i => i.place !== 'passport'), opts.now, view.sensor ? toggleDevice : null);
  const device = deviceOpen.has(root) && view.sensor ? deviceView(view, ev => opts.onAction?.(ev), toggleDevice) : null;
  const nav = navBar(view.nav, opts.heading ?? null, ev => opts.onAction?.(ev)) || courseBar(view.course, opts.heading ?? null);
  const popupUp = Boolean(view.talk || view.popups?.length);
  const team = teamBar(opts.team, tab, opts.mapTools);
  // a message first; otherwise an open talk with a character (Ink) — both over any tab
  // a message never covers a talk: it waits for the talk's end (owner 2026-12-31, D-112)
  const popup = talkView(view, ev => opts.onAction?.(ev)) || popupView(view, ev => opts.onAction?.(ev), opts.now, opts.onShowOnMap || null);
  // owner 2027-01-01: a new goal's bar pulses for ~3 s once the screen is free (no message or talk over it)
  if (nav) { const key = navKey(view.nav); if (key !== pulse.key && !popupUp) { pulse.key = key; pulse.until = (opts.now ?? Date.now()) + PULSE_MS; }
    // the bar is redrawn every fix: the animation goes on from where it was (a negative delay), not from the start
    const left = pulse.until - (opts.now ?? Date.now());
    if (key === pulse.key && left > 0) { nav.classList.add('is-new'); nav.style.setProperty('--pulse-at', `${left - PULSE_MS}ms`); } }
  // a question waits while the player looks at the map: a strip with «Ответить» → «Сейчас» (never switched by itself)
  const asking = tab === 'map' ? askStrip(view, opts) : null;
  if (tab === 'map' && opts.mapHost && prevBody?.dataset.tab === 'map' && prevBody.contains(opts.mapHost)) {
    root.querySelector('.ph-status')?.replaceWith(status);
    root.querySelector('.ph-hud')?.remove();
    root.querySelector('.ph-nav')?.remove();
    root.querySelector('.ph-team')?.remove();
    if (team) root.querySelector('.ph-status')?.after(team);
    if (nav) root.querySelector('.ph-status')?.after(nav);
    if (hud) root.querySelector('.ph-status')?.after(hud);
    root.querySelector('.ph-tabs')?.replaceWith(tabs);
    root.querySelector('.ph-askbar')?.remove();
    if (asking) root.insertBefore(asking, tabs);
    root.querySelector('.ph-popup')?.remove();
    root.querySelector(':scope > .ph-device')?.remove();
    if (device) root.insertBefore(device, root.querySelector(':scope > .ph-mini'));
    if (popup) root.insertBefore(popup, root.querySelector(':scope > .ph-mini'));
    syncMinigame(root, view.mini ?? null, ev => opts.onAction?.(ev), opts.now ?? Date.now());
    return;
  }
  holdPresses(root);
  const fresh = h('div', {class: `ph-body${tab === 'map' ? ' is-map' : ''}`, 'data-tab': tab});
  if (tab === 'map' && opts.mapHost) fresh.append(opts.mapHost);
  else if (tab === 'bag') fresh.append(...passportCard(view, opts), ...handSlot(view, ev => opts.onAction?.(ev), toggleDevice), bagView(view.bag || [], ev => opts.onAction?.(ev)));
  else if (tab === 'quests') fresh.append(...questLog(view.activities || [], ev => opts.onAction?.(ev), opts));
  else if (tab === 'diary') fresh.append(diaryView(opts.diary || []), ...(opts.field ? [fieldButtons(opts.field)] : []));
  else fresh.append(nowView(opts, kept));
  // Nothing changed in the tab — the old body stays in place, untouched (memoized render, as React.memo /
  // shouldComponentUpdate): a scrollbar being dragged or a wheel scroll is not cut by the redraw (QA 2026-12-09)
  const same = Boolean(prevBody && tab !== 'map' && prevBody.dataset.tab === tab && prevBody.className === fresh.className
    && prevBody.innerHTML === fresh.innerHTML);
  const body = same ? prevBody : fresh;
  // everything else goes but an open mini-game: its frame must stay in the page (taken out, the puzzle would restart)
  for (const c of [...root.childNodes]) if (c !== body && !c.classList?.contains('ph-mini') && !c.classList?.contains('ph-help')) c.remove();
  const keep = root.querySelector(':scope > .ph-mini');
  if (!same) root.insertBefore(body, keep);
  for (const x of [status, hud, nav, team].filter(Boolean)) root.insertBefore(x, body);
  const after = body.nextSibling;
  for (const x of [asking, tabs, device, popup].filter(Boolean)) root.insertBefore(x, after);
  syncMinigame(root, view.mini ?? null, ev => opts.onAction?.(ev), opts.now ?? Date.now());
  if (tab === 'map') opts.onMapShown?.();
  if (scroll && !same) body.scrollTop = scroll;
  if (focusKey) root.querySelector(`input[data-key="${CSS.escape(focusKey)}"]`)?.focus();
  focusNewAsk(root, body, tab, view);
}

// Scenarist's letter 2026-12-17: a command at the bottom of «Сейчас» («Обыскать») asked its question at the top, out of
// sight. Focus management of dialogs (WAI-ARIA APG: focus moves into the dialog that opens): a question that a press
// of the player just opened is scrolled into view and gets the focus. Questions the world opens by itself (GPS) and
// ordinary redraws never move the scroll.
const PRESS_MS = 4000;
function focusNewAsk(root, body, tab, view) {
  const ids = new Set((view.asks || []).map(q => q.id));
  const before = root._asks || new Set();
  root._asks = ids;
  if (tab !== 'now' || Date.now() - (root._pressAt || 0) > PRESS_MS) return;
  const fresh = [...ids].find(id => !before.has(id));
  if (!fresh) return;
  const card = body.querySelector(`[data-ask="${CSS.escape(fresh)}"]`);
  if (!card) return;
  root._pressAt = 0;
  card.scrollIntoView?.({block: 'nearest', behavior: 'smooth'});
  card.querySelector('button')?.focus({preventScroll: true});
}

// One press — one action (scenario department 2026-12-06): a pressed button shows it at once and stays pressed (and
// disabled) until the screen is redrawn with the result, so a second quick press cannot send the action twice.
const HELD = new WeakSet();
function holdPresses(root) {
  if (HELD.has(root)) return;
  HELD.add(root);
  root.addEventListener('click', e => {
    if (e.target.closest?.('.ph-commands button')) root._pressAt = Date.now(); // focusNewAsk: the player asked for it
    // not the map tab: it is never rebuilt (its own buttons switch layers, size, «ко мне»)
    const b = e.target.closest?.('.ph-body:not(.is-map) button, .ph-popup button');
    if (!b || b.disabled) return;
    b.classList.add('is-pressed');
    setTimeout(() => { if (b.isConnected) b.disabled = true; }, 0); // after its own handler ran
    setTimeout(() => { if (b.isConnected) { b.disabled = false; b.classList.remove('is-pressed'); } }, 1500); // no redraw came
  });
}

/** «Панель игрока» (Free Play stage 4): the scenarist's indicators — a number, a bar, text or yes/no — always in sight. */
export function hudBar(items, now, onDevice = null) {
  if (!items.length) return null;
  return h('div', {class: 'ph-hud', role: 'status', 'aria-label': t('play.hud')}, items.map(it => {
    const s = hudShown(it, now);
    // D-079: the plaque of the sensor in hand opens the device («развернуть»); no fresh GPS — say so, not «—»
    const device = it.id === 'hand-sensor' && onDevice;
    if (it.id === 'hand-sensor' && (it.value === null || it.value === undefined)) s.text = t('play.dev.nogps');
    return h(device ? 'button' : 'div', {...(device ? {type: 'button', onclick: onDevice, title: t('play.dev.open')} : {}),
      class: `ph-ind${s.low ? ' is-low' : ''}${it.id === 'hand-sensor' ? ' is-device' : ''}`, 'data-id': it.id, style: it.color && /^#[0-9a-fA-F]{6}$/.test(it.color) ? `--ind: ${it.color}` : null},
      h('span', {class: 'ph-ind-name'}, withPic(it.icon, it.title)),
      h('b', {class: 'ph-ind-value'}, s.text),
      s.ratio !== undefined ? h('span', {class: 'ph-ind-bar'}, h('i', {style: {width: `${Math.round(s.ratio * 100)}%`}})) : null);
  }));
}

/** The strip over the map (D-064): the first question waiting (its speaker, its first words) or «N вопроса ждут». */
function askStrip(view, opts) {
  const list = waitingQuestions(view, opts.unseen || []);
  if (!list.length) return actionStrip(view, opts);
  const q = list[0];
  // Russian plural by the CLDR rule (2–4 «вопроса», 5+ «вопросов», but 11–14 «вопросов»)
  const n = list.length, few = n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14);
  const words = n > 1 ? t(few ? 'play.askbar.few' : 'play.askbar.many', n) : (q.text.length > 90 ? `${q.text.slice(0, 88).trimEnd()}…` : q.text);
  const quick = quickAnswers(list);
  return h('div', {class: `ph-askbar${quick ? ' is-quick' : ''}${q.emphasis === 'strong' ? ' is-strong' : ''}`, role: 'status'},
    h('span', {class: 'ph-askbar-text'}, list.length === 1 && q.from ? [withPic(q.from.icon, q.from.title), ': '] : '❓ ', words),
    quick ? h('span', {class: 'ph-askbar-answers'}, quick.map(a => h('button', {type: 'button', class: 'button primary',
      onclick: () => opts.onAction?.({type: 'answer', ask: q.id, option: a.option})}, a.label)))
      : h('button', {type: 'button', class: 'button primary', onclick: () => opts.onTab?.('now')}, (list.length === 1 && q.button) || t('play.askbar.answer')));
}

/** No question waits: the one action where the player stands, as a button on the strip (D-112: no tab jump). */
function actionStrip(view, opts) {
  const list = nearActions(view);
  if (!list.length) return null;
  const a = list[0];
  return h('div', {class: 'ph-askbar is-quick is-action', role: 'status'},
    h('span', {class: 'ph-askbar-text'}, withPic(a.icon, a.title), list.length > 1 ? ` · ${t('play.askbar.more', list.length - 1)}` : ''),
    h('span', {class: 'ph-askbar-answers'}, h('button', {type: 'button', class: 'button primary',
      onclick: () => opts.onAction?.({type: 'command', obj: a.obj, command: a.command})}, a.label || t('play.take'))),
    list.length > 1 ? h('button', {type: 'button', class: 'button', onclick: () => opts.onTab?.('now')}, t('play.askbar.all')) : null);
}

/**
 * The one text of the game (D-068 step 1): every scenario text the player reads goes through it — line breaks kept
 * (an empty line = a new paragraph), long words and links wrap to the phone's width. Later: markup, named styles, CLS links.
 */
// owner 2027-01-02: an action inside the text — «{hand:dF|Возьми детектор в руку}» is a button in the sentence: one touch,
// the thing is in hand (the links of Twine / Ink, the item links of RPG quest texts). Live in the current goal and the
// quest log; elsewhere (the diary, the past) — its words only. ID: a thing of the backpack worn in hand.
const TEXT_ACTION = /\{hand:([A-Za-z0-9_#-]{1,40})\|([^{}|]{1,60})\}/g;
let live = null;
export function plainText(text) { return typeof text === 'string' ? text.replace(TEXT_ACTION, (_, id, words) => words) : text; }
function handLink(id, words) {
  const view = live?.view || {}, held = view.hand?.id === id;
  const it = (view.bag || []).find(x => x.id === id);
  if (held) return h('span', {class: 'ph-textact is-done'}, t('play.textact.held', it?.title || view.hand?.title || words));
  if (!it || it.wear !== 'hand') return h('span', {class: 'ph-textact is-off', title: t('play.textact.missing')}, `✋ ${words}`);
  return h('button', {type: 'button', class: 'ph-textact', onclick: () => live?.act({type: 'hand', item: id})}, `✋ ${words}`);
}
function withActions(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(TEXT_ACTION)) { if (m.index > at) out.push(text.slice(at, m.index)); out.push(handLink(m[1], m[2])); at = m.index + m[0].length; }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
function gameText(text, tag = 'p', cls = '', {actions = false} = {}) {
  const body = typeof text === 'string' && text.includes('{hand:') ? (actions ? withActions(text) : plainText(text)) : text;
  return h(tag, {class: cls ? `ph-text ${cls}` : 'ph-text'}, body);
}

/** A tab's counter (D-055): nothing at 0, a number, «9+»; age — ms since it rose (breathes a few seconds; none with «reduce motion»). */
function tabBadge(n, age) {
  const text = badgeText(Number(n) || 0);
  // it breathes a few seconds from its last rise, then stays (D-067 addendum: no endless motion)
  return text ? h('i', {class: `ph-badge${Number.isFinite(age) ? ' is-breathe' : ''}`, 'aria-label': t('play.badge', text),
    style: Number.isFinite(age) ? {animationDelay: `${-Math.round(age)}ms`} : undefined}, text) : null;
}

/** «Сообщение на экране»: the first message of the queue over any tab; OK (or × for a timed one) closes it. */
function popupView(view, act, now, showOnMap = null) {
  const m = view.popups?.[0];
  if (!m) return null;
  const left = m.timed && Number.isFinite(now) ? Math.max(0, Math.ceil((m.until - now) / 1000)) : null;
  return h('div', {class: 'ph-popup', role: 'alertdialog', 'aria-label': m.title || t('play.popup')},
    h('div', {class: 'ph-popup-card'},
      m.kind === 'ready' ? h('h3', {}, t('play.ready.title')) : m.title || m.icon ? h('h3', {}, withPic(m.icon, m.title)) : null,
      gameText(m.kind === 'ready' ? (m.customer ? t('play.ready.back', m.text, m.customer) : t('play.ready.text', m.text)) : m.text),
      m.insight ? insightView(m.insight) : null,
      h('div', {class: 'ph-popup-foot'},
        view.popups.length > 1 ? h('small', {}, t('play.popup.more', view.popups.length - 1)) : h('span'),
        left !== null ? h('small', {}, t('play.popup.left', left)) : null,
        m.map && showOnMap ? h('span', {class: 'ph-popup-actions'},
          h('button', {type: 'button', class: 'button', onclick: () => act({type: 'close-popup', name: m.name})}, t('play.popup.ok')),
          h('button', {type: 'button', class: 'button primary', onclick: () => { act({type: 'close-popup', name: m.name}); showOnMap(m.map); }}, t('play.popup.map')))
          : h('button', {type: 'button', class: 'button primary', onclick: () => act({type: 'close-popup', name: m.name})}, m.timed ? '×' : t('play.popup.ok')))));
}

/**
 * The team (stage 5a): the newest ping of a teammate not yet seen — «⚠️ Игрок 2: опасность · 👍 Вижу»; on the map
 * tab one toolbar (owner 2026-12-11): the four team signals (when the scenario allows pings) │ the map tools «Моё место»,
 * «Я и цель», ✏️ «Пометки» (D-100), ⚙️ (tools: {me(), fit(), marks(), marksOpen(), hasMarks(), layers(), following(), layersOpen(), buttons()}, D-063). On a narrow screen icons only.
 */
export function teamBar(team, tab, tools = null) {
  if (!team && !(tools && tab === 'map')) return null;
  const parts = [];
  if (team) teamBanner(team, parts);
  if (tab === 'map') {
    // field test 2 (owner 2026-12-14): one short word under the icon, one line; the full name stays for the screen
    // reader and the long press; a narrow phone shows icons only (CSS container query)
    const btn = (key, icon, label, onclick, extra = {}) => h('button', {type: 'button', class: `button${extra.on ? ' is-on' : ''}`, title: label, 'aria-label': label,
      'data-tool': key, ...(extra.pressed !== undefined ? {'aria-pressed': String(extra.pressed)} : {}), onclick}, pic(icon), h('small', {}, extra.short || label));
    const pings = team?.canPing ? Object.entries({here: '📍', danger: '⚠️', found: '💎', help: '🆘'})
      .map(([k, icon]) => btn(k, icon, t(`play.ping.${k}`), () => team.onPing(k), {short: t(`play.ping.${k}.short`)})) : [];
    // «Ко мне» lights up when the map no longer follows the player (Google Maps, Pokémon GO: the re-centre button)
    // D-063: «Моё место», «Я и цель» as the player chose in ⚙️; the gear itself is always there
    const shown = tools?.buttons?.() || {};
    const mapBtns = tools ? [
      shown.me !== false ? btn('me', '🎯', t('pmap.me'), () => tools.me(), {on: !tools.following(), short: t('pmap.me.short')}) : null,
      shown.fit !== false && tools.fit ? btn('fit', '🧭', t('pmap.fit'), () => tools.fit(), {short: t('pmap.fit.short')}) : null,
      // D-100: «Мои пометки» — the player's own drawings (only where the map can draw them)
      shown.marks !== false && tools.marks && tools.hasMarks?.() ? btn('marks', '✏️', t('pmap.marks'), () => tools.marks(), {pressed: tools.marksOpen(), on: tools.marksOpen(), short: t('pmap.marks.short')}) : null,
      btn('layers', '⚙️', t('pmap.settings'), () => tools.layers(), {pressed: tools.layersOpen(), short: t('pmap.settings.short')})].filter(Boolean) : [];
    if (pings.length || mapBtns.length) parts.push(h('div', {class: `ph-pingbar${pings.length && mapBtns.length ? ' is-full' : ''}`},
      ...pings, pings.length && mapBtns.length ? h('span', {class: 'ph-toolsep', 'aria-hidden': 'true'}) : null, ...mapBtns));
  }
  return parts.length ? h('div', {class: 'ph-team'}, ...parts) : null;
}
function teamBanner(team, parts) {
  const fresh = team.pings.find(p => !p.mine && !p.seenByMe);
  const mine = team.pings.find(p => p.mine);
  if (fresh) parts.push(h('div', {class: 'ph-ping-banner'}, h('span', {}, pic(fresh.icon), ' ', h('b', {}, fresh.name), ': ', t(`play.ping.${fresh.kind}`)),
    h('button', {type: 'button', class: 'button', onclick: () => team.onSee(fresh.id)}, t('play.ping.see'))));
  else if (mine) parts.push(h('div', {class: 'ph-ping-banner is-mine'}, h('span', {}, pic(mine.icon), ' ', t(`play.ping.${mine.kind}`), ' · ',
    mine.seenBy.length ? t('play.ping.seen-by', mine.seenBy.join(', ')) : t('play.ping.unseen')),
    team.onUnping ? h('button', {type: 'button', class: 'button ph-unping', title: t('play.ping.unping'), onclick: () => team.onUnping(mine.id)}, t('play.ping.unping-short')) : null));
}

/**
 * Navigation to a goal (owner 2026-12-06): an arrow with metres (turned by the compass; without one — north up),
 * «горячо-холодно» (a coloured bar, a word, closer / farther), a detector (the same; it also beeps — the lab / phone).
 */
/** How long a new goal's bar pulses (three soft flashes). */
export const PULSE_MS = 3000;
const pulse = {key: null, until: 0};
/** What makes a goal new: its target, its mode and its search area. */
export const navKey = nav => (nav ? [nav.target, nav.mode, (nav.sectors?.cells || []).join(',')].join('|') : null);
/** A tap on the bar opens the handbook at «Стрелка и навигация» (owner 2027-01-01). */
const navHelp = e => e.currentTarget.dispatchEvent(new CustomEvent('qg-help', {bubbles: true, detail: {topic: 'map.nav'}}));
/**
 * A course (owner 2027-01-02): the leg of a legend on the bar — «КП1 · азимут 75° · 120 м · перекрёсток» — with the
 * phone's heading next to a needle: the needle points along the bearing, the number turns green within 10° («на курсе»);
 * without a bearing («дорога словами») the needle points north. «пройдено 60 из 120 м» — the pace count. The goal's
 * place is never shown: an arrow to the goal comes only from navigate() (the hint ladder), which takes the bar's place.
 */
export const ON_COURSE_DEG = 10;
export function courseBar(c, heading) {
  if (!c) return null;
  const h0 = heading === null || heading === undefined ? null : Math.round(((heading % 360) + 360) % 360);
  const diff = c.bearing === null || h0 === null ? null : Math.abs((((c.bearing - h0) % 360) + 540) % 360 - 180);
  const on = diff !== null && diff <= ON_COURSE_DEG;
  const turn = c.bearing === null ? -(h0 ?? 0) : c.bearing - (h0 ?? 0);
  const walked = c.of ? t('play.course.walked', Math.min(c.walked, 9999), c.of) : c.walked ? t('play.course.walked-only', c.walked) : '';
  return h('div', {class: `ph-nav is-arrow is-course${on ? ' is-on' : ''}`, role: 'button', tabindex: '0', 'aria-label': t('play.nav.help'), onclick: navHelp},
    h('span', {class: 'ph-nav-arrow', style: {transform: `rotate(${Math.round(turn)}deg)`}, 'aria-hidden': 'true'}, c.bearing === null ? '🧭' : '⬆'),
    // three short lines (the map's room): «КП1 · азимут 75°» / «120 м · перекрёсток» / «пройдено 60 из 120 м»
    h('span', {class: 'ph-nav-text is-course'},
      h('b', {}, c.label || t('play.course.leg'), c.bearing !== null ? ` · ${t('play.course.bearing', c.bearing)}` : ''),
      c.text ? gameText(c.text, 'small', 'ph-course-text') : null, walked ? h('small', {class: 'ph-course-walked'}, walked) : null),
    c.bearing === null ? null : h('span', {class: 'ph-course-head'}, h0 === null ? t('play.course.nocompass') : on ? t('play.course.on', h0) : `${h0}°`));
}
export function navBar(nav, heading, act = null) {
  if (!nav) return null;
  return navBarOf(nav, heading);
}
function navBarOf(nav, heading) {
  // D-115: a search area of sectors — the arrow to their centre; inside them it goes out: «ищи»
  if (nav.sectors) {
    const sec = nav.sectors;
    const where = h('small', {class: 'ph-nav-sectors'}, sec.words);
    if (sec.inside) {
      return h('div', {class: 'ph-nav is-arrow is-search', role: 'button', tabindex: '0', 'aria-label': t('play.nav.help'), onclick: navHelp},
        h('span', {class: 'ph-nav-arrow', 'aria-hidden': 'true'}, '🔍'),
        // two lines (owner 2027-01-01: the map's room): «Тайник · лист u1pf · 4mh, 4mk» / «ищи · 🌡️ тепло · ближе»
        h('span', {class: 'ph-nav-text'}, h('b', {}, nav.title), h('small', {class: 'ph-nav-sectors is-inline'}, sec.words),
          h('small', {class: 'ph-nav-state'}, t('play.nav.search'), nav.level ? ` · 🌡️ ${t(`play.nav.${nav.level}`)}` : '',
            nav.trend ? h('span', {class: `ph-nav-trend is-${nav.trend}`}, ` · ${t(`play.nav.${nav.trend}`)}`) : null)));
    }
    const turn = nav.bearing === null ? 0 : nav.bearing - (heading ?? 0);
    const m = nav.distance === null ? t('play.nav.nogps') : nav.distance >= 1000 ? t('play.nav.km', (Math.round(nav.distance / 100) / 10).toLocaleString('ru-RU')) : t('play.nav.m', nav.distance);
    return h('div', {class: 'ph-nav is-arrow', role: 'button', tabindex: '0', 'aria-label': t('play.nav.help'), onclick: navHelp},
      h('span', {class: 'ph-nav-arrow', style: {transform: `rotate(${Math.round(turn)}deg)`}, 'aria-hidden': 'true'}, '⬆'),
      h('span', {class: 'ph-nav-text'}, h('b', {}, nav.title), h('small', {}, sec.left ? `${t('play.nav.left')} · ${m}` : m, heading === null && nav.bearing !== null ? ` · ${t('play.nav.north')}` : ''), where));
  }
  const metres = nav.distance === null ? t('play.nav.nogps') : nav.distance === 0 ? t('play.nav.here') : (nav.distance >= 1000 ? t('play.nav.km', (Math.round(nav.distance / 100) / 10).toLocaleString('ru-RU')) : t('play.nav.m', nav.distance));
  const trend = nav.trend ? h('small', {class: `ph-nav-trend is-${nav.trend}`}, t(`play.nav.${nav.trend}`)) : null;
  if (nav.mode === 'arrow') {
    const turn = nav.bearing === null ? 0 : nav.bearing - (heading ?? 0);
    return h('div', {class: 'ph-nav is-arrow', role: 'button', tabindex: '0', 'aria-label': t('play.nav.help'), onclick: navHelp},
      h('span', {class: 'ph-nav-arrow', style: {transform: `rotate(${Math.round(turn)}deg)`}, 'aria-hidden': 'true'}, '⬆'),
      h('span', {class: 'ph-nav-text'}, h('b', {}, nav.title), h('small', {}, metres, heading === null && nav.bearing !== null ? ` · ${t('play.nav.north')}` : '')), trend);
  }
  const level = nav.level || 'cold';
  return h('div', {class: `ph-nav is-${nav.mode} is-${level}`, role: 'button', tabindex: '0', 'aria-label': t('play.nav.help'), onclick: navHelp},
    h('span', {class: 'ph-nav-level'}, nav.mode === 'detector' ? '📡' : '🌡️', ' ', t(`play.nav.${level}`)),
    h('span', {class: 'ph-nav-text'}, h('b', {}, nav.title)), trend);
}

/** A talk with a character (Ink dialogue): portrait, the lines, the player's answers — or «Закончить». */
function talkView(view, act) {
  const d = view.talk;
  if (!d) return null;
  return h('div', {class: 'ph-popup ph-talk', role: 'dialog', 'aria-label': d.title},
    h('div', {class: 'ph-popup-card'},
      h('h3', {}, pic(d.icon, 'qg-emoji is-big'), ' ', d.title),
      ...d.lines.map(l => gameText(l)),
      d.choices.length
        ? h('div', {class: 'ph-options ph-talk-choices'}, d.choices.map((c, i) => h('button', {type: 'button', class: 'button', onclick: () => act({type: 'talk-choice', option: i})}, c)))
        : null,
      h('div', {class: 'ph-popup-foot'}, h('span'),
        h('button', {type: 'button', class: `button${d.ended ? ' primary' : ''}`, onclick: () => act({type: 'talk-close'})}, t(d.ended ? 'play.talk.end' : 'play.talk.leave')))));
}

function nowView(opts, kept) {
  const {view} = opts;
  const act = ev => opts.onAction?.(ev);
  // Free Play (owner 2026-12-06): no «Начать квест» — the world starts by itself; the game map loads in the background
  const packInfo = opts.pack ? packLine(opts.pack, opts) : null;
  if (!view.started) return h('div', {class: 'ph-now'}, packInfo, h('p', {class: 'ph-empty'}, t('play.entering')));
  // Free Play: the game is over only when it was ended (block, organizer, a finish marked «ends»)
  if (view.ended) {
    return h('div', {class: 'ph-card ph-finish'}, h('h3', {}, t('play.ended')), gameText(view.ended.text || view.finished?.text || ''),
      view.points !== null ? h('p', {class: 'ph-big'}, t('play.points', view.points)) : null);
  }
  const out = packInfo ? [packInfo] : [];
  // D-110 «Не могу подойти → другое место» lives here, with the goal (Pokémon GO / Ingress: a spot's report is in its card,
  // never on the map — a rare action does not take the map's room)
  // owner 2027-01-01: the move cannot be undone, so the card asks once, in place — what will happen and why (the reason goes
  // to the report: the organizer learns what blocks the layout). Nielsen: error prevention for an irreversible step.
  if (view.nav?.other) {
    const card = h('div', {class: 'ph-card ph-goal'});
    const plain = () => card.replaceChildren(h('span', {}, '🎯 ', h('b', {}, view.nav.title)),
      h('button', {type: 'button', class: 'button', title: t('play.nav.other.tip'), onclick: asking}, t('play.nav.other')));
    const go = why => () => act({type: 'relocate', target: view.nav.target, why});
    function asking() {
      card.replaceChildren(h('p', {}, t('play.nav.other.ask', view.nav.title)),
        h('div', {class: 'ph-goal-why'},
          h('button', {type: 'button', class: 'button primary', onclick: go('closed')}, t('play.nav.other.closed')),
          h('button', {type: 'button', class: 'button primary', onclick: go('danger')}, t('play.nav.other.danger')),
          h('button', {type: 'button', class: 'button', onclick: plain}, t('play.nav.other.cancel'))));
    }
    plain();
    out.push(card);
  }
  // …an ended activity (Free Play stage 2): «выполнена» / «провалена»; the world and the other activities go on
  // fresh ones (2 minutes) on «Сейчас»; all of them stay in the journal («Дневник»)
  // until the player closes it («Ознакомлен», QA 2026-12-09): the result stays in «Поручения» and the diary; the id is
  // the activity and the moment of that run — a new run tells again
  const gone = new Set(view.dismissed || []);
  const over = (view.activities || []).filter(a => (a.state === 'done' || a.state === 'failed') && !gone.has(`act:${a.id}@${a.at}`))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  for (const a of over) out.push(h('div', {class: `ph-card ph-finish ph-dismissable${a.state === 'failed' ? ' is-failed' : ''}`},
    h('button', {type: 'button', class: 'ph-dismiss', 'aria-label': t('play.dismiss'), title: t('play.dismiss'),
      onclick: () => act({type: 'dismiss', id: `act:${a.id}@${a.at}`})}, '×'),
    h('h3', {}, `${a.state === 'done' ? '🏁' : '✖'} ${t(`play.act.${a.state}`, a.title)}`), a.text ? gameText(a.text) : null));
  if (over.length) out.push(h('div', {class: 'ph-card'}, view.points !== null ? h('p', {class: 'ph-big'}, t('play.points', view.points)) : null,
    h('small', {}, t('play.world-goes-on'))));
  // running activities with a time limit: the time left, always in sight
  for (const a of (view.activities || []).filter(x => x.state === 'running' && x.until)) {
    const left = Math.max(0, a.until - opts.now);
    out.push(h('div', {class: `ph-card ph-timer${left < 60000 ? ' is-low' : ''}`}, h('b', {}, `⏱ ${a.title}`), ' ', t('play.act.left', fmtTime(left))));
  }
  // «вопрос игроку с вариантами» — on top: the game waits for the player's choice
  // D-056: a character's question starts with the character's own plate (who speaks, then the line, then the
  // answers — the dialogue box of RPGs); its separate card waits under the question until it is answered
  const asking = new Set((view.asks || []).map(q => q.from?.id).filter(Boolean));
  // owner 2027-01-01: the interactive panel looks interactive (an accent frame, one filled main button, the rest quiet)
  // and the story around it stays calm — visual hierarchy; «strong» is the scenario's «ткнуть носом»
  for (const q of view.asks || []) {
    const head = q.from?.title || q.place?.title || '';
    const em = q.emphasis || 'normal';
    const tag = q.tag || (em === 'strong' ? t('play.act.tag.strong') : '');
    out.push(h('div', {class: `ph-card ph-ask ph-act is-${em}${q.from ? ' is-from' : ''}`, 'data-ask': q.id, style: flashStyle(`ask:${q.id}`, opts.now)},
      tag ? h('span', {class: 'ph-act-tag'}, tag) : null,
      q.from ? h('h3', {class: 'ph-speaker'}, withPic(q.from.icon, q.from.title)) : q.place ? h('h3', {class: 'ph-speaker'}, withPic('📍', q.place.title)) : h('h3', {}, t('play.ask')),
      q.text ? gameText(withoutTitle(q.text, head)) : null,
      h('div', {class: 'ph-options'}, q.options.map((o, i) => h('button', {type: 'button',
        class: i === 0 ? 'button primary' : q.options.length === 2 ? 'button is-ghost' : 'button',
        onclick: () => act({type: 'answer', ask: q.id, option: i})}, o)))));
  }
  // choices of the story («развилка»): a decision waits — as a question, before the goals
  for (const it of view.items.filter(x => x.kind === 'choice')) {
    out.push(h('div', {class: 'ph-card'}, h('h3', {}, it.title || t('play.choice')), it.text ? gameText(it.text) : null,
      h('div', {class: 'ph-options'}, it.options.map(o => h('button', {type: 'button', class: 'button',
        onclick: () => act({type: 'choose', node: it.id, option: o.id})}, o.title)))));
  }
  // D-057: the goal tracker — the goal in focus as a card (with its activity's steps), the others as rows; a task the
  // player stands at is always a full card (its buttons are needed now)
  const goals = goalsOf(view);
  if (goals.focus) {
    const steps = stepsOf(view, goals.focus);
    out.push(taskCard(goals.focus, act, kept, opts, {focus: view.items.filter(x => x.kind === 'task').length > 1, steps}));
  }
  for (const it of view.items.filter(x => x.kind === 'task' && x !== goals.focus && x.inside)) out.push(taskCard(it, act, kept, opts));
  const rows = goals.rows.filter(x => !x.inside);
  if (rows.length || goals.more) {
    out.push(h('div', {class: 'ph-goals'}, h('small', {class: 'ph-goals-head'}, t('play.goals.other')),
      rows.map(g => { const d = knownDistance(g);
        return h('button', {type: 'button', class: `ph-goal-row${g.main ? ' is-main' : ''}`, title: t('play.goals.pin'),
          onclick: () => act({type: 'focus', node: g.id})},
        h('span', {class: 'ph-goal-title'}, g.title || t('play.task')), d !== null ? h('small', {}, t('play.goals.dist', roundDistance(d))) : null); }),
      goals.more ? h('button', {type: 'button', class: 'linklike', onclick: () => opts.onTab?.('quests')}, t('play.goals.more', goals.more)) : null));
  }
  for (const it of view.items.filter(x => x.kind === 'parallel')) {
    out.push(h('div', {class: 'ph-group'}, h('b', {}, it.title), it.text ? gameText(it.text) : null,
      h('small', {}, t('play.parallel', it.count, it.target))));
  }
  // K4: who and what is near — with their buttons (a command «с чем» opens its list of targets). D-057: one with
  // nothing to do (no buttons, no text) takes no card — a line «Рядом: …» (an NPC without «!» in MMOs)
  const near = (view.near || []).filter(x => !(x.kind === 'char' && asking.has(x.id)));
  const idle = near.filter(o => o.kind !== 'zone' && !o.commands.length && !o.text);
  for (const o of near.filter(x => !idle.includes(x))) out.push(nearCard(o, act));
  // nothing open: the last story line instead of «nothing to do» (a recap), so the player keeps the thread
  if (!view.items.length && !(view.asks || []).length && near.length === idle.length) {
    const recap = view.waiting ? '' : recapOf(opts.diary);
    out.push(h('div', {class: 'ph-card'}, recap ? [h('small', {class: 'ph-recap-head'}, t('play.recap')), gameText(recap, 'p', 'ph-recap-text')]
      : h('p', {}, view.waiting ? t('play.waiting') : t('play.nothing'))));
  }
  if (idle.length) out.push(h('p', {class: 'ph-near-line'}, t('play.near-line'), ' ', idle.map((o, i) => [i ? ', ' : '', withPic(o.icon, o.title)])));
  return h('div', {class: `ph-now${(view.asks || []).some(q => q.emphasis === 'strong') ? ' has-strong' : ''}`}, out);
}

// a panel that appears flashes once (~1.2 s); the screen is redrawn every GPS fix, so the animation goes on from where
// it was (a negative delay), as the navigation bar's pulse
const FLASH_MS = 1200;
const flashes = new Map();
function flashStyle(key, now = Date.now(), ms = FLASH_MS, prop = '--flash-at') {
  if (!flashes.has(key)) { flashes.set(key, now); if (flashes.size > 200) flashes.delete(flashes.keys().next().value); }
  const age = now - flashes.get(key);
  return age < ms ? `${prop}: -${age}ms` : null;
}

/** The game map in the background — pack: {state: 'none'|'changed'|'loading'|'ready'|'error'|'no-area', size, done, total, error}.
 * A thin line while it loads or fails; nothing once it is in the phone. */
function packLine(pk, opts) {
  if (pk.state === 'ready' || pk.state === 'no-area') return null;
  if (pk.state === 'error') {
    return h('div', {class: 'ph-packline is-error'}, h('span', {}, t('pack.error', pk.error || '')),
      h('button', {type: 'button', class: 'button', onclick: () => opts.onPack?.()}, t('pack.retry')));
  }
  const pct = pk.total ? Math.round(100 * pk.done / pk.total) : null;
  return h('div', {class: 'ph-packline'}, h('span', {}, pct === null ? t('pack.loading-short') : t('pack.loading-pct', pct)),
    h('div', {class: `ph-progress${pct === null ? ' is-unknown' : ''}`, role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100',
      'aria-valuenow': pct === null ? null : String(pct)}, h('i', {style: {width: pct === null ? '40%' : `${pct}%`}})));
}

function taskCard(it, act, kept, opts, {focus = false, steps = null} = {}) {
  // owner 2027-01-02: the goal itself is what the player reads first — a plate under the heading (🎯, an accent tint and
  // stripe), one flash when the text changes (D-117: every change of the step rewrites it); calmer than an action panel
  // …and the 🎯 pulses three times (3 × 1 s, as the navigation bar), then rests (owner 2027-01-02)
  const gkey = `goal:${it.id}:${String(it.text).length}:${String(it.text).slice(0, 40)}`;
  const goal = it.text ? h('div', {class: 'ph-goal-text', style: flashStyle(gkey, opts.now)},
    h('span', {class: 'ph-goal-mark', 'aria-hidden': 'true', style: flashStyle(`${gkey}:mark`, opts.now, 3000, '--pulse-at')}, '🎯'), ' ', gameText(it.text, 'p', '', {actions: true})) : null;
  const parts = [h('h3', {}, focus ? `📌 ${it.title || t('play.task')}` : it.title || t('play.task')), goal, ...progressLines(it)];
  // D-057: the steps of its activity (only those the player knows) — the checklist of the tracked quest
  if (steps) parts.push(h('ul', {class: 'ph-steps', 'aria-label': steps.title}, steps.steps.map(x =>
    h('li', {class: x.done === 'ok' ? 'is-done' : x.done === 'failed' ? 'is-failed' : x.focus ? 'is-focus' : ''},
      // setStepResult: the story's own mark and words («❌ … (пусто)»); the technical state stays in the class
      // the past is calm (grey-green, the story's emoji kept), the current step leads with ▶
      x.focus && x.done !== 'ok' && x.done !== 'failed' ? '▶ ' : '', x.result?.icon ? `${x.result.icon} ` : x.done === 'ok' ? '✓ ' : x.done === 'failed' ? '✖ ' : x.focus ? '' : '○ ', x.title || t('play.task'),
      x.result?.text && !x.focus ? h('small', {}, ` · ${x.result.text}`) : null))));
  // What the player sees on the way is the organizer's choice per task (text / map point / distance) — the distance
  // is shown only in the "distance" mode, and only once.
  if (it.show === 'map-point') {
    parts.push(opts.mapHost ? h('button', {type: 'button', class: 'linklike ph-hint-line', onclick: () => opts.onTab?.('map')}, t('play.on-map'))
      : h('p', {class: 'ph-hint-line'}, t('play.on-map')));
  }
  const many = it.checks.length > 1;
  if (many) parts.push(h('small', {class: 'ph-need'}, it.need >= it.checks.length ? t('play.need-all') : t('play.need-n', it.need, it.checks.length)));
  for (const c of it.checks) {
    const done = c.state === 'ok';
    if (c.kind === 'gps') {
      parts.push(h('div', {class: `ph-check${done ? ' is-done' : ''}`},
        done ? t('play.check.done') : it.inside ? h('div', {class: 'ph-here'}, h('b', {}, t('play.here')),
          h('button', {type: 'button', class: 'button primary', onclick: () => act({type: 'confirm', node: it.id})}, c.confirm || t('play.confirm')))
          : h('span', {class: it.show === 'distance' ? 'ph-distance' : ''},
            it.show === 'distance' && Number.isFinite(it.distance) ? t('play.go-distance', roundDistance(it.distance)) : t('play.go'))));
      continue;
    }
    if (c.kind === 'script') { // «по сценарию»: the player does what the task says, the scenario counts it
      parts.push(h('div', {class: `ph-check${done ? ' is-done' : ''}`}, done ? t('play.check.done') : h('small', {}, t('play.check.script'))));
      continue;
    }
    const key = `${it.id}:${c.kind}`;
    const labelled = c.kind === 'code' || c.kind === 'answer';
    const inputId = `ph-entry-${it.id}-${c.kind}`;
    const labelText = t(labelled ? `play.entry.label.${c.kind}` : `play.check.${c.kind}`);
    const input = h('input', {type: 'text', id: inputId, class: labelled ? 'ph-check-entry' : '', 'data-key': key, value: kept[key] ?? '', autocomplete: 'off',
      placeholder: t(labelled ? `play.entry.placeholder.${c.kind}` : `play.check.${c.kind}`), 'aria-label': labelText});
    const send = () => { if (input.value.trim()) act({type: 'submit', node: it.id, kind: c.kind, value: input.value}); input.value = ''; };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    parts.push(h('div', {class: `ph-check${done ? ' is-done' : ''}`},
      done ? t('play.check.done') : [labelled ? h('label', {class: 'ph-input-label', for: inputId}, labelText) : null,
        h('div', {class: 'ph-row'}, input, h('button', {type: 'button', class: 'button', onclick: send}, t('play.send'))),
        c.state === 'wrong' ? h('small', {class: 'ph-wrong'}, t('play.wrong', it.attempts)) : null]));
  }
  return h('div', {class: `ph-card${it.inside ? ' is-here' : ''}${focus ? ' is-focus' : ''}`}, parts);
}

/** The card of what is near — a character or a zone (D-049) with its buttons. One renderer for the game and the editor's
 *  «👁 Как увидит игрок» (D-078 доп.): what the scenarist previews is what the phone draws. */
export function nearCard(o, act) {
  // a zone as an object (D-049): «в зоне», its story state (or the state table's label), «заблокировано»
  const zone = o.kind === 'zone';
  const stateText = o.stateLabel || (o.state !== 'new' ? t(`blk.zstate.${o.state}`) : null);
  const live = !(zone && o.locked) && o.commands.some(c => !c.off);
  return h('div', {class: `ph-card ph-near${zone ? ` ph-zone is-${o.locked ? 'locked' : o.state}` : ''}${live ? ' ph-act is-normal' : ''}`}, h('h3', {}, withPic(o.icon, o.title)),
    zone ? h('small', {class: 'ph-zone-state'}, [t('play.zone.inside'), stateText, o.locked ? t('play.zone.locked') : null].filter(Boolean).join(' · ')) : null,
    o.text ? gameText(o.text) : null,
    o.commands.length ? (zone && o.locked ? h('div', {class: 'ph-cmds is-locked'}, o.commands.map(c => h('button', {type: 'button', class: 'button', disabled: true}, c.title || c.id))) : commandButtons(o, act)) : null);
}

/** K4: the buttons of a character or an item; «с чем» → a list of targets to tap. */
function commandButtons(o, act) {
  return h('div', {class: 'ph-options ph-commands'}, o.commands.map(c => {
    const title = c.title || (c.id === 'talk' ? t('play.talk') : t('play.take'));
    // D-078: unavailable — grey, the reason next to the title; a tap only repeats the reason (no action)
    if (c.off != null) return h('button', {type: 'button', class: 'button is-off', 'aria-disabled': 'true', title: c.off,
      // the tap still goes to the game: it refuses (nothing happens) and the report records the try and its reason
      onclick: e => { const b = e.currentTarget; b.classList.remove('is-nudge'); void b.offsetWidth; b.classList.add('is-nudge'); act({type: 'command', obj: o.id, command: c.id}); }},
      title, h('small', {class: 'ph-cmd-why'}, ` · ${c.off || t('play.cmd.off')}`));
    if (!c.with) return h('button', {type: 'button', class: 'button', onclick: () => act({type: 'command', obj: o.id, command: c.id})}, title);
    return h('details', {class: 'ph-with'}, h('summary', {class: 'button'}, `${title} ▸`),
      c.targets.length ? h('div', {class: 'ph-options'}, c.targets.map(x => h('button', {type: 'button', class: 'button',
        onclick: () => act({type: 'command', obj: o.id, command: c.id, with: x.id})}, withPic(x.icon, x.title)))) : h('small', {}, t('play.no-targets')));
  }));
}

const deviceOpen = new WeakSet(); // screen roots with the device unfolded (D-079)

/**
 * D-079: the paper doll's one working slot — «В руке» (head, neck, body, the second hand come with their things). Only
 * when the backpack holds something worn in hand: a universe without such things sees the backpack as before.
 */
function handSlot(view, act, toggleDevice) {
  const can = (view.bag || []).some(it => it.wear === 'hand');
  if (!can && !view.hand) return [];
  const held = view.hand;
  return [h('div', {class: `ph-hand${held ? ' is-held' : ''}`},
    h('span', {class: 'ph-hand-slot', 'aria-hidden': 'true'}, held ? pic(held.icon, 'qg-emoji is-big') : '✋'),
    h('span', {class: 'ph-hand-what'}, h('small', {}, t('play.hand.slot'), ' ', helpButton('bag.hand')), h('b', {}, held ? held.title : t('play.hand.empty'))),
    held ? h('span', {class: 'ph-hand-acts'},
      view.sensor ? h('button', {type: 'button', class: 'button', onclick: toggleDevice}, t('play.dev.open')) : null,
      h('button', {type: 'button', class: 'button', onclick: () => act({type: 'hand', item: null})}, t('play.hand.put'))) : null)];
}

/** D-079: the device unfolded — the big reading, and the zone's own buttons when the player is inside what it senses. */
function deviceView(view, act, close) {
  const r = view.sensor;
  const zone = r.near ? (view.near || []).find(o => o.kind === 'zone' && o.id === r.near) : null;
  const shown = Number.isFinite(r.value) ? `${r.value}%` : t('play.dev.nogps');
  return h('div', {class: 'ph-device', role: 'dialog', 'aria-label': r.title},
    h('div', {class: 'ph-device-head'}, h('b', {}, withPic(r.icon, r.title)), helpButton('bag.device'), h('button', {type: 'button', class: 'button', onclick: close}, t('play.dev.close'))),
    h('div', {class: 'ph-device-read', role: 'status'},
      r.label ? h('small', {}, r.label) : null,
      h('strong', {}, shown),
      h('span', {class: 'ph-device-bar'}, h('i', {style: {width: `${Number.isFinite(r.value) ? r.value : 0}%`}}))),
    zone && zone.commands.length && !zone.locked
      ? h('div', {class: 'ph-device-acts'}, h('small', {}, withPic(zone.icon, zone.title)), commandButtons(zone, act))
      : h('p', {class: 'ph-device-hint'}, t(Number.isFinite(r.value) ? 'play.dev.far' : 'play.dev.wait')),
    h('button', {type: 'button', class: 'button ph-device-put', onclick: () => { close(); act({type: 'hand', item: null}); }}, t('play.hand.put')));
}

/** K2: the backpack — the things the player carries, with their properties. */
/** «🪪 Паспорт сталкера» (owner 2027-01-01): the player's name and the indicators the scenario keeps off the map — the
 *  character sheet of games (Pip-Boy STAT, the PDA statistics of the stalker games). */
export function passportCard(view, opts = {}) {
  const rows = (view.hud || []).filter(i => i.place === 'passport');
  if (!rows.length) return [];
  return [h('section', {class: 'ph-card ph-passport', 'aria-label': t('play.passport')},
    h('h3', {}, t('play.passport'), view.me?.name ? h('small', {}, ` · ${view.me.name}`) : null),
    h('dl', {}, rows.flatMap(it => [h('dt', {}, withPic(it.icon, it.title)), h('dd', {}, hudShown(it, opts.now).text)])))];
}
function bagView(bag, act) {
  if (!bag.length) return h('p', {class: 'ph-empty'}, t('play.bag.empty'));
  return h('ul', {class: 'ph-bag'}, bag.map(it => h('li', {},
    h('span', {class: 'ph-bag-icon', 'aria-hidden': 'true'}, pic(it.icon, 'qg-emoji is-big')),
    h('span', {}, h('b', {}, it.title),
      it.text ? gameText(it.text, 'span', 'ph-bag-text') : null,
      Object.keys(it.props || {}).length ? h('small', {}, Object.entries(it.props).map(([k, v]) => `${k}: ${v === true ? t('play.yes') : v === false ? t('play.no') : v}`).join(' · ')) : null,
      it.commands?.length ? commandButtons(it, act) : null,
      // D-079: a thing worn in hand — «✋ Взять в руку» (the one in hand is shown in the slot above)
      it.wear === 'hand' && !it.inHand ? h('div', {class: 'ph-cmds'}, h('button', {type: 'button', class: 'button', onclick: () => act({type: 'hand', item: it.id})}, t('play.hand.take'))) : null,
      it.inHand ? h('small', {class: 'ph-in-hand'}, t('play.hand.in')) : null))));
}

// «прогресс задания» (D-043): «Собрано металлолома 2/3» lines and the reversible «готово к сдаче»
function progressLines(it) {
  if (!it.progress?.length) return [];
  return [h('ul', {class: 'ph-progress-lines'}, it.progress.map(l => h('li', {class: l.n >= l.of ? 'is-done' : ''},
    h('span', {}, l.label), h('b', {}, `${l.shown ?? Math.min(l.n, l.of)}/${l.of}`)))),
  it.ready ? h('p', {class: 'ph-ready'}, t('play.ready.short')) : null].filter(Boolean);
}

// «Поручения» (D-043): Активные / Выполненные / Проваленные; a card — customer · reward, the open tasks with their
// counters, «Готово к сдаче», «Отказаться» (where the scenario allows) with what it costs, confirmed on the card itself
let abandoning = null;
const QUEST_SECTIONS = [['running', 'active'], ['done', 'done'], ['failed', 'failed']];
function questLog(acts, act, opts) {
  const now = opts.now;
  const out = [];
  for (const [state, key] of QUEST_SECTIONS) {
    const list = acts.filter(a => a.state === state);
    out.push(h('h3', {class: 'ph-journal-head'}, `${t(`play.quests.${key}`)}${list.length ? ` · ${list.length}` : ''}`));
    if (!list.length) { out.push(h('p', {class: 'ph-empty'}, t(`play.quests.none.${key}`))); continue; }
    out.push(h('ol', {class: 'ph-journal'}, list.map(a => questCard(a, act, now))));
  }
  const best = journalView(acts.filter(a => a.repeat && a.best), now);
  return [...out, ...best];
}
// Accordion (progressive disclosure; WAI-ARIA APG accordion via the native <details>): the row — title, customer,
// status, the short progress; open — the tasks and counters, reward, the price of abandoning, the actions, its history.
// Several may be open; which ones is kept across redraws.
const openCards = new Set();
function questCard(a, act, now) {
  const open = (a.tasks || []).filter(x => x.open);
  const ready = open.length > 0 && open.every(x => x.ready);
  const sub = [a.customer ? t('play.quests.customer', a.customer) : null, a.reward || null].filter(Boolean).join(' · ');
  const status = a.state === 'running' ? (ready ? t('play.quests.ready') : t('play.act.state.running'))
    : a.state === 'failed' && a.reason === 'abandon' ? t('play.quests.abandoned') : t(`play.act.state.${a.state}`);
  const short = open.flatMap(x => x.progress || []).map(l => `${l.shown ?? Math.min(l.n, l.of)}/${l.of}`).join(', ');
  const confirming = abandoning === a.id && a.state === 'running';
  // open / closed is remembered at the press itself: the «toggle» event comes a moment later, and a redraw of the
  // screen in between would bring back the old state (QA 2026-12-11: a done card would not close)
  const details = h('details', {class: 'ph-quest', open: openCards.has(a.id)},
    h('summary', {onclick: e => {
      e.preventDefault();
      const d = e.currentTarget.parentElement, open = !d.open;
      if (open) openCards.add(a.id); else openCards.delete(a.id);
      d.open = open;
    }},
      h('b', {}, `${JOURNAL_ICON[a.state]} ${a.title}`),
      sub ? h('small', {}, sub) : null,
      h('small', {}, [status, short || null, a.until && a.state === 'running' ? t('play.act.left', fmtTime(Math.max(0, a.until - now))) : null,
        a.points ? t('play.points', a.points) : null].filter(Boolean).join(' · '))),
    a.state === 'running' ? open.map(x => h('div', {class: 'ph-quest-task'}, h('span', {}, x.title || plainText(x.text)), x.text && x.title ? gameText(x.text, 'small', '', {actions: true}) : null, ...progressLines(x))) : null,
    a.state !== 'running' && a.text ? gameText(a.text) : null,
    ready && a.customer ? h('p', {class: 'ph-ready'}, t('play.ready.back-short', a.customer)) : null,
    a.abandon && a.abandonText && a.state === 'running' ? h('small', {}, t('play.quests.abandon-cost', a.abandonText)) : null,
    a.state === 'running' && a.abandon ? abandonControl(a, act, confirming) : null,
    (a.story || []).length ? h('div', {class: 'ph-quest-history'}, h('small', {}, t('play.quests.history')),
      h('ol', {}, a.story.map(d => h('li', {}, h('small', {}, new Date(d.at).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'}), ' · ', t(`play.diary.${d.kind}`)),
        ' ', d.title || d.text || '')))) : null);
  return h('li', {class: `j-${a.state}${ready ? ' is-ready' : ''}`}, details);
}
// the confirmation lives on the card (no browser dialog); it survives the redraws of the screen via «abandoning»
function abandonControl(a, act, confirming) {
  if (!confirming) {
    const btn = h('button', {type: 'button', class: 'button ph-abandon-btn', onclick: () => { abandoning = a.id; btn.replaceWith(abandonControl(a, act, true)); }}, t('play.quests.abandon'));
    return btn;
  }
  const box = h('div', {class: 'ph-abandon'}, h('p', {}, t('play.quests.abandon-ask', a.title)), a.abandonText ? h('p', {}, h('b', {class: 'ph-text'}, a.abandonText)) : null,
    h('div', {class: 'ph-popup-foot'},
      h('button', {type: 'button', class: 'button', onclick: () => { abandoning = null; box.replaceWith(abandonControl(a, act, false)); }}, t('play.quests.abandon-no')),
      h('button', {type: 'button', class: 'button danger', onclick: () => { abandoning = null; act({type: 'abandon', activity: a.id}); }}, t('play.quests.abandon-yes'))));
  return box;
}

// Free Play 2в: the journal of activities — how each stands, its points and time, the best run of a repeatable one
function journalView(acts, now) {
  if (!acts.length) return [];
  const time = a => (a.state === 'running' ? now - a.since : a.state === 'idle' ? null : a.at - a.since);
  return [h('h3', {class: 'ph-journal-head'}, t('play.journal')), h('ol', {class: 'ph-journal'}, acts.map(a => h('li', {class: `j-${a.state}`},
    h('b', {}, `${JOURNAL_ICON[a.state]} ${a.title}`),
    h('small', {}, [t(`play.act.state.${a.state}`), a.reason === 'timeout' && a.state === 'failed' ? t('play.diary.timeout') : null, a.points ? t('play.points', a.points) : null,
      time(a) !== null ? fmtTime(time(a)) : null, a.until && a.state === 'running' ? t('play.act.left', fmtTime(Math.max(0, a.until - now))) : null,
      a.runs > 1 ? t('play.act.runs', a.runs) : null].filter(Boolean).join(' · ')),
    a.repeat && a.best ? h('small', {}, t('play.act.best', t(`play.act.state.${a.best.state}`), a.best.points, a.best.ms !== null ? fmtTime(a.best.ms) : '—')) : null)))];
}
const JOURNAL_ICON = {idle: '○', running: '▶', done: '🏁', failed: '✖'};

// D-089: whether the cloud copy of the report reached the developer (null — this player does not send one).
function cloudLine(c) {
  if (!c) return null;
  const hhmm = ms => new Date(ms).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
  return h('p', {class: 'ph-field-cloud'}, c.error ? t('play.field.cloud-error') : c.sentAt ? t('play.field.cloud', hhmm(c.sentAt)) : t('play.field.cloud-wait'));
}
// The field report (D-051): the journal of this walk for the debrief — copy as text, or download the text / the KML.
function fieldButtons(field) {
  const status = h('small', {class: 'ph-field-status', role: 'status'});
  const say = text => { status.textContent = text; };
  return h('div', {class: 'ph-field'},
    h('p', {class: 'ph-field-lead'}, t('play.field.lead')),
    cloudLine(field.cloud),
    // developer mode (owner 2026-12-16): only the organizer sees it, next to the report
    field.dev ? h('div', {class: 'ph-dev-switch'},
      h('button', {type: 'button', class: `button${field.dev.on ? ' primary' : ''}`, onclick: () => field.dev.toggle()}, field.dev.on ? t('play.dev.on') : t('play.dev.offline')),
      h('small', {}, t('play.dev.note'))) : null,
    h('div', {class: 'ph-field-buttons'},
      h('button', {type: 'button', class: 'button', onclick: async () => say(await field.copy() ? t('play.field.copied') : t('play.field.copy-failed'))}, t('play.field.copy')),
      h('button', {type: 'button', class: 'button', onclick: () => { field.download('md'); say(t('play.field.saved')); }}, t('play.field.md')),
      h('button', {type: 'button', class: 'button', onclick: () => { field.download('kml'); say(t('play.field.saved')); }}, t('play.field.kml'))),
    status,
    // the report of the playthrough before «Начать заново» (one report per playthrough, owner 2026-12-14)
    field.previous ? h('div', {class: 'ph-field-prev'}, h('small', {}, t('play.field.prev')),
      h('button', {type: 'button', class: 'button', onclick: () => { field.download('md', 'prev'); say(t('play.field.saved')); }}, t('play.field.md')),
      h('button', {type: 'button', class: 'button', onclick: () => { field.download('kml', 'prev'); say(t('play.field.saved')); }}, t('play.field.kml'))) : null,
    // D-070: a new game (as «New game» of any game: asked first; the report goes on, the past run marked in it)
    field.restart ? h('div', {class: 'ph-restart'}, h('button', {type: 'button', class: 'button', onclick: () => field.restart()}, t('play.restart')),
      h('small', {}, t('play.restart.hint'))) : null);
}

// The diary: newest first by default, «Старые сверху» on a switch (the player's choice, kept in this browser); only the
// view is ordered — the stored events stay as they came (QA 2026-12-09)
const DIARY_ORDER_KEY = 'qg.diaryOrder';
const diaryOldFirst = () => { try { return localStorage.getItem(DIARY_ORDER_KEY) === 'old'; } catch { return false; } };
function diaryView(diary) {
  if (!diary.length) return h('p', {class: 'ph-empty'}, t('play.diary.empty'));
  const oldFirst = diaryOldFirst();
  const wrap = h('div', {class: 'ph-diary-wrap'},
    h('button', {type: 'button', class: 'linklike ph-diary-order', onclick: () => {
      try { localStorage.setItem(DIARY_ORDER_KEY, oldFirst ? 'new' : 'old'); } catch { /* private mode: this view only */ }
      wrap.replaceWith(diaryView(diary));
    }}, t(oldFirst ? 'play.diary.order-old' : 'play.diary.order-new')),
    diaryList(oldFirst ? diary : [...diary].reverse(), !oldFirst));
  return wrap;
}
/** The insight of a message (scenario rule 15.12): its title (default «💡 Озарение») and the next action. */
const insightView = ins => h('div', {class: 'ph-insight'}, h('b', {}, ins.title || t('play.insight')), gameText(ins.text, 'span'));
function diaryList(diary, newestFirst = false) {
  return h('ol', {class: 'ph-diary'}, diary.filter(d => d.text || d.points).map(d =>
    h('li', {class: `d-${d.kind}`},
      h('small', {}, new Date(d.at).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'}), ' · ', t(`play.diary.${d.kind}`)),
      d.title ? h('b', {}, d.title) : null,
      d.kind === 'points' ? h('span', {}, t('play.points-delta', d.points > 0 ? `+${d.points}` : d.points))
        : d.kind === 'item' ? h('span', {}, t(d.got ? 'play.item.got' : 'play.item.lost', d.text))
        : d.kind === 'talk' && d.me ? gameText(t('play.talk.me', d.text), 'span')
        : d.insight ? (newestFirst ? [insightView(d.insight), gameText(d.text, 'span')] : [gameText(d.text, 'span'), insightView(d.insight)])
        : gameText(d.text, 'span'))));
}


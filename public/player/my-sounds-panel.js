// D-107: «Звуки» in the player's gear — sound on/off, vibration, and per event: standard / own file / silence, ▶ to hear.
import {h} from '../ui/h.js';
import {t} from '../i18n.js';
import {MY_SOUND_EVENTS, loadPrefs, savePrefs, modeOf, checkFile, checkLength, maxSeconds} from './my-sounds.js';
import {soundOn, setSoundOn, playUi, saveMySound, dropMySound, decodeSound} from '../ui/sounds.js';

let note = null; // the last message of the section: {event, key, args}

/** The section's rows; redraw() repaints the gear after a change. check(on, label, onchange, hint) is the gear's row. */
export function soundRows({check, head, redraw}) {
  const prefs = loadPrefs();
  const set = patch => { savePrefs({...prefs, ...patch}); redraw(); };
  const setEvent = (e, v) => set({events: {...prefs.events, [e]: v}});
  async function pick(e, input) {
    const file = input.files?.[0];
    input.value = '';
    let err = checkFile(file);
    if (!err) {
      try {
        const bytes = await file.arrayBuffer();
        const buf = await decodeSound(bytes);
        err = checkLength(e, buf.duration);
        if (!err) { await saveMySound(e, {name: file.name, type: file.type, bytes}); setEvent(e, {mode: 'file', name: file.name}); note = null; playUi(e, {force: true}); redraw(); return; }
      } catch { err = 'mysnd.err.read'; }
    }
    note = {event: e, key: err, args: [maxSeconds(e)]};
    redraw();
  }
  const row = e => {
    const mode = modeOf(prefs, e);
    const input = h('input', {type: 'file', accept: 'audio/*', hidden: true, onchange: ev => pick(e, ev.target)});
    const btn = (m, text, onclick) => h('button', {type: 'button', class: mode === m ? 'is-on' : '', 'aria-pressed': String(mode === m), onclick}, text);
    return h('div', {class: 'pmap-size pmap-sound'},
      h('span', {}, t(`mysnd.ev.${e}`), mode === 'file' ? h('small', {}, ` · ${prefs.events[e].name}`) : null),
      h('div', {class: 'pmap-choices'},
        btn('default', t('mysnd.default'), () => { dropMySound(e).catch(() => {}); setEvent(e, null); }),
        btn('file', t('mysnd.file'), () => input.click()),
        btn('off', t('mysnd.off'), () => setEvent(e, {mode: 'off'})),
        h('button', {type: 'button', 'aria-label': t('mysnd.play'), disabled: mode === 'off', onclick: () => playUi(e, {force: true})}, '▶'),
        input),
      note?.event === e ? h('small', {class: 'pmap-sound-err'}, t(note.key, ...note.args)) : null);
  };
  return [
    head(t('mysnd.h')),
    check(soundOn(), t('mysnd.on'), v => { setSoundOn(v); redraw(); }),
    check(prefs.vibrate, t('mysnd.vibrate'), v => set({vibrate: v}), t('mysnd.vibrate-hint')),
    ...(soundOn() ? [h('p', {class: 'pmap-hint'}, t('mysnd.hint')), ...MY_SOUND_EVENTS.map(row)] : []),
  ];
}

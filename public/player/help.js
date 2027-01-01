// «Справочник игрока» (D-073, owner 14.12): the player's handbook is built from the program itself — the list of what
// must be explained comes from the code's own constants (tabs, map buttons, settings of the gear, ping kinds), so a
// new button without its help fails the tests (as Unity's [Tooltip] / Unreal's UPROPERTY meta sit next to the code,
// «documentation as code»). Texts live in the locale (help.<topic>.title / .text). Pure; tests/player-help.test.mjs,
// generated docs/PLAYER_GUIDE.md (scripts/player-guide.mjs).
import {MAP_BUTTONS, MAP_DEFAULTS} from './mapdata.js';
import {PING_KINDS} from '../party/team.js';
import {HINT_TABS} from './hints.js';

/** The tabs of the player's screen (screen.js shows the ones the game needs). */
export const PLAYER_TABS = Object.freeze(['now', ...HINT_TABS]);
/** Settings of the gear that the player meets (the buttons' switches are the map buttons' own topics). */
const GEAR = [...Object.keys(MAP_DEFAULTS).filter(k => k !== 'buttons'), 'sounds']; // D-107: «Звуки» live on the phone, not in the map settings

export const HELP_SECTIONS = Object.freeze([
  {id: 'start', topics: ['start.join', 'start.gps', 'start.screen']},
  {id: 'tabs', topics: PLAYER_TABS.map(k => `tab.${k}`)},
  {id: 'map', topics: ['map.nav', ...MAP_BUTTONS.map(k => `map.btn.${k}`), 'map.tap', 'map.toolbar']},
  {id: 'gear', topics: GEAR.map(k => `gear.${k}`)},
  {id: 'team', topics: [...Object.keys(PING_KINDS).map(k => `ping.${k}`), 'team.mates']},
  {id: 'world', topics: ['world.zone', 'world.card', 'world.off', 'world.locked', 'world.char', 'world.ask', 'world.popup']},
  {id: 'bag', topics: ['bag.items', 'bag.take', 'bag.hand', 'bag.device']},
  {id: 'mini', topics: ['mini.play', 'mini.leave', 'mini.giveup']},
  {id: 'phone', topics: ['phone.online', 'phone.foreground', 'phone.battery', 'phone.update']},
  {id: 'report', topics: ['report.field', 'report.restart']},
].map(s => Object.freeze({...s, topics: Object.freeze(s.topics)})));

export const HELP_TOPICS = Object.freeze(HELP_SECTIONS.flatMap(s => s.topics));
export const sectionOf = topic => HELP_SECTIONS.find(s => s.topics.includes(topic))?.id ?? null;

/** Search: every word of the query in the title or the text (case and «ё» aside). → [topic…] */
export function searchHelp(query, text) {
  const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return HELP_TOPICS.filter(k => { const all = norm(`${text(`phelp.${k}.title`)} ${text(`phelp.${k}.text`)}`); return words.every(w => all.includes(w)); });
}

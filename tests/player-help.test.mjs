// D-073: the player's handbook is built from the program — every tab, map button, gear setting and ping kind has its
// help; no help is left of a removed element; every «?» points at an existing topic; the document is up to date.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import ru from '../public/locales/ru.js';
import {HELP_SECTIONS, HELP_TOPICS, PLAYER_TABS, searchHelp, sectionOf} from '../public/player/help.js';
import {MAP_BUTTONS, MAP_DEFAULTS} from '../public/player/mapdata.js';
import {PING_KINDS} from '../public/party/team.js';
import {playerGuide} from '../scripts/player-guide.mjs';

const t = k => ru[k] ?? k;

test('every topic and section has its texts in the locale', () => {
  for (const s of HELP_SECTIONS) assert.ok(ru[`phelp.sec.${s.id}`], s.id);
  for (const k of HELP_TOPICS) {
    assert.ok(ru[`phelp.${k}.title`], `${k}: no title`);
    assert.ok(ru[`phelp.${k}.text`] && ru[`phelp.${k}.text`].length > 20, `${k}: no text`);
  }
  assert.equal(new Set(HELP_TOPICS).size, HELP_TOPICS.length, 'a topic in two sections');
});

test('the program\'s own elements are all explained: tabs, map buttons, gear settings, pings', () => {
  for (const k of Object.keys(ru).filter(x => /^play\.tab\.\w+$/.test(x)).map(x => x.slice(9))) assert.ok(PLAYER_TABS.includes(k), `tab ${k} without help`);
  for (const k of MAP_BUTTONS) assert.ok(HELP_TOPICS.includes(`map.btn.${k}`), `map button ${k}`);
  for (const k of Object.keys(MAP_DEFAULTS).filter(x => x !== 'buttons')) assert.ok(HELP_TOPICS.includes(`gear.${k}`), `gear ${k}`);
  for (const k of Object.keys(PING_KINDS)) assert.ok(HELP_TOPICS.includes(`ping.${k}`), `ping ${k}`);
});

test('no help is left of a removed element', () => {
  const known = new Set(HELP_TOPICS.flatMap(k => [`phelp.${k}.title`, `phelp.${k}.text`]));
  const ui = new Set(['phelp.title', 'phelp.search', 'phelp.back', 'phelp.close', 'phelp.more', 'phelp.nothing', 'phelp.about', 'phelp.open']);
  for (const k of Object.keys(ru).filter(x => x.startsWith('phelp.'))) assert.ok(known.has(k) || ui.has(k) || /^phelp\.sec\./.test(k), `dead help ${k}`);
});

test('every «?» of the interface points at an existing topic', () => {
  const dir = new URL('../public/player/', import.meta.url);
  const used = [];
  for (const f of readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/helpButton\('([\w.]+)'\)|detail: \{topic: '([\w.]+)'\}/g)) used.push(m[1] || m[2]);
  }
  assert.ok(used.length >= 3, 'the «?» buttons are found');
  for (const k of used) assert.ok(HELP_TOPICS.includes(k), `«?» to an unknown topic ${k}`);
});

test('search finds by any words of the title or the text; the section of a topic', () => {
  assert.ok(searchHelp('батарея', t).includes('phone.battery'));
  assert.ok(searchHelp('в руку', t).includes('bag.hand'));
  assert.deepEqual(searchHelp('   ', t), []);
  assert.equal(sectionOf('gear.wake'), 'gear');
});

test('docs/PLAYER_GUIDE.md is generated from the program', () => {
  const file = readFileSync(new URL('../docs/PLAYER_GUIDE.md', import.meta.url), 'utf8');
  assert.equal(file, `${playerGuide()}\n`, 'docs/PLAYER_GUIDE.md is out of date: run `node scripts/player-guide.mjs`');
});

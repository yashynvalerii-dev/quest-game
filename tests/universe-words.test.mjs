// «Движок для любых вселенных» (owner 14.12, audit 14.12): the engine and its common texts carry no words of a
// particular universe. Such words are allowed only as EXAMPLES in hints and the dialog sample (listed here, each with
// its reason) and in the catalogue of universes; never in a default value, a label, or the engine's own strings.
// Comments may name where code came from (STALKER GPS, Radar Fox) — they are not shown to anyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import ru from '../public/locales/ru.js';

export const UNIVERSE_WORDS = /аномал|сталкер|stalker|торгов(ец|ца|цу|цем)|учён(ый|ого|ому)|артефакт|магия|магическ|заклинан|пират|детектив|зомби|мутант|зона отчуждения|радиац|кровосос|дракон|эльф|орк\b/i;

// key → why a universe word is fine there (an example among others, a catalogue name, a credit of the source)
const EXAMPLES = {
  'ed.check.script.hint': 'пример в подсказке',
  'lab.gps-hint': 'источник алгоритма (STALKER GPS)',
  'ed.dialog.placeholder': 'образец диалога Ink, сценарист заменяет',
  'ed.sensor.hint': 'перечень примеров для разных вселенных',
  'blk.qg_fog_on.tip': 'источник алгоритма',
  'blk.qg_hud_show.tip': 'пример в подсказке',
  'blk.qg_act_fail.tip': 'пример в подсказке',
  'ed.fog.hint': 'источник алгоритма',
  'lib.u.stalker': 'каталог вселенных библиотеки',
  'lib.u.detective': 'каталог вселенных библиотеки',
  'lib.u.pirates': 'каталог вселенных библиотеки',
  'blk.qg_move_to.tip': 'пример в подсказке',
  'blk.qg_count_of.tip': 'пример в подсказке',
  'ed.act.abandon-ph': 'пример в поле ввода',
  'ed.area.alias-ph': 'пример имени участка',
};

test('locale texts: universe words only where they are examples; never in a default', () => {
  for (const [k, v] of Object.entries(ru)) {
    if (k.startsWith('osm.')) continue; // the map's own words for real objects (shops are «торговые»)
    if (!UNIVERSE_WORDS.test(v)) continue;
    assert.ok(EXAMPLES[k], `«${k}» carries a universe word («${v.slice(0, 60)}…»): make it neutral, or list it as an example with a reason`);
    assert.ok(!/default|-ph$|placeholder/.test(k) || ['ed.dialog.placeholder', 'ed.act.abandon-ph', 'ed.area.alias-ph'].includes(k), `${k}: a default must be neutral`);
  }
  for (const k of Object.keys(EXAMPLES)) assert.ok(ru[k] !== undefined, `the example list names a missing key ${k}`);
});

test('engine code: no universe words in its strings (comments aside)', () => {
  const dir = new URL('../public/engine/', import.meta.url);
  for (const f of readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    const strings = code.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) || [];
    for (const s of strings) assert.ok(!UNIVERSE_WORDS.test(s), `${f}: ${s.slice(0, 80)}`);
  }
});

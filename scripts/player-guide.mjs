// The player's handbook as a document (D-073): generated from the same catalogue the phone shows (public/player/help.js)
// and the locale texts — never written by hand; tests/player-help.test.mjs fails when it is out of date.
// Run: `node scripts/player-guide.mjs` (writes docs/PLAYER_GUIDE.md).
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {HELP_SECTIONS} from '../public/player/help.js';
import {APP} from '../public/version.js';
import {t} from '../public/i18n.js';

const OUT = fileURLToPath(new URL('../docs/PLAYER_GUIDE.md', import.meta.url));

export function playerGuide() {
  const out = [`# ${t('phelp.title').replace(/^📖\s*/, '')} игрока`, '',
    `Сгенерировано из программы (${APP.version} ${APP.build}): \`node scripts/player-guide.mjs\`. Тот же текст — в телефоне игрока: «?» в строке статуса и «📖 Справочник» в шестерёнке карты. Руками не править.`, ''];
  for (const s of HELP_SECTIONS) {
    out.push(`## ${t(`phelp.sec.${s.id}`)}`, '');
    for (const k of s.topics) out.push(`**${t(`phelp.${k}.title`)}** — ${t(`phelp.${k}.text`)}`, '');
  }
  return out.join('\n').trimEnd();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(OUT, `${playerGuide()}\n`);
  console.log(`docs/PLAYER_GUIDE.md: ${HELP_SECTIONS.length} sections`);
}

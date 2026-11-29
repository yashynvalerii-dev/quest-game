// Builds the downloadable palette: copies the shared map modules from public/ into the package (exact copies — the
// tests compare them), then `npm pack` into public/downloads. Run: node nodered/build.mjs
import {copyFileSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'nodered/node-red-contrib-quest-game');
export const SHARED = ['vendor/gamegis-client.js', 'map/osm.js', 'map/style.js', 'map/labels.js', 'i18n.js', 'locales/ru.js', 'locales/ru-osm.js',
  'quest/format.js', 'quest/edit.js', 'quest/nodered.js', 'engine/shape.js', 'engine/logic.js', 'vendor/json-logic.js'];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const f of SHARED) {
    mkdirSync(dirname(join(pkg, 'lib', f)), {recursive: true});
    copyFileSync(join(root, 'public', f), join(pkg, 'lib', f));
  }
  // Node-RED falls back to en-US when the editor language has no catalog: until an English text exists, en-US is a
  // copy of the scenario department's Russian files (owner 2026-11-28: texts are theirs, logic is ours).
  mkdirSync(join(pkg, 'locales/en-US'), {recursive: true});
  for (const f of ['quest-game.json', 'quest-game.html']) copyFileSync(join(pkg, 'locales/ru', f), join(pkg, 'locales/en-US', f));
  const out = join(root, 'public/downloads');
  for (const f of readdirSync(out)) if (f.startsWith('node-red-contrib-quest-game-')) rmSync(join(out, f));
  console.log(execFileSync('npm', ['pack', '--pack-destination', out], {cwd: pkg, encoding: 'utf8'}).trim());
}

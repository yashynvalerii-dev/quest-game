// Object map against REAL Broker data (runs in GitHub Actions: Broker's sites are not reachable from Claude's
// sandbox). Part 1 (always): every published full-map area → buildObjects → stats; fails if any element is lost.
// Part 2 (--shots, needs the `playwright` package): the real constructor screen with real Leaflet and the real
// area, hover/click probes and screenshots. Output: reports/map/ — counts and pictures only, no coordinates.
import {mkdirSync, writeFileSync, readFileSync, existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {join, extname} from 'node:path';
import {createAreaSource} from '../public/map/areas.js';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'reports/map');
mkdirSync(OUT, {recursive: true});

// Reports go to Git: numbers and words only. Any number with 5+ decimals looks like a coordinate — refuse.
export function assertSafe(text) {
  if (/\d+\.\d{5,}/.test(text)) throw new Error('report contains coordinate-like numbers');
  return text;
}

async function stats() {
  const source = createAreaSource();
  const areas = await source.list();
  if (!areas.length) throw new Error('Broker publishes no full-map areas');
  const out = [];
  for (const a of areas) {
    const t0 = performance.now();
    const built = await source.load(a.id);
    const ms = Math.round(performance.now() - t0);
    const types = {};
    for (const o of built.objects) types[`${o.type}:${o.shape}`] = (types[`${o.type}:${o.shape}`] || 0) + 1;
    const unnamedTypes = {};
    for (const o of built.objects) if (!o.tags.name) unnamedTypes[o.kind] = (unnamedTypes[o.kind] || 0) + 1;
    out.push({id: a.id, name: a.name, dataTimestamp: built.area.dataTimestamp, license: built.area.license, loadMs: ms,
      ...built.stats, types, unnamedByKind: unnamedTypes});
    console.log(`${a.id}: ${built.stats.elements} elements → drawn ${built.stats.drawn}, in cards ${built.stats.covered}, ` +
      `lost ${built.stats.skipped}; named ${built.stats.named}; ${ms} ms`);
  }
  writeFileSync(join(OUT, 'stats.json'), assertSafe(JSON.stringify({checkedAt: new Date().toISOString(), areas: out}, null, 2)) + '\n');
  const lost = out.filter(a => a.skipped > 0);
  if (lost.length) throw new Error(`elements lost: ${lost.map(a => `${a.id} ${a.skipped} (${a.skippedKeys.join(', ')})`).join('; ')}`);
  return out;
}

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'};
function serve() {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path === '/harness.html' ? join(ROOT, 'scripts/object-map-harness.html') : join(ROOT, 'public', path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream'}).end(readFileSync(file));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function shots() {
  const {chromium} = await import('playwright');
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport: {width: 1440, height: 860}, deviceScaleFactor: 1});
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${base}/harness.html`);
  await page.waitForFunction(() => window.ready === true || window.failed, null, {timeout: 60000});
  await page.waitForFunction(() => /\d/.test(document.querySelector('.ed-area-status')?.textContent || ''), null, {timeout: 60000});
  await page.waitForTimeout(2500); // OSM tiles
  const probes = [];
  let menuTask = '';
  const shot = async name => page.screenshot({path: join(OUT, `${name}.png`)});
  await shot('1-overlay');
  // hover + click on a 5×4 grid of the map: what does the organizer get under the cursor?
  const box = await page.locator('.ed-map').boundingBox();
  for (let iy = 1; iy <= 4; iy++) for (let ix = 1; ix <= 5; ix++) {
    const x = box.x + box.width * ix / 6, y = box.y + box.height * iy / 5;
    await page.mouse.move(x, y);
    await page.waitForTimeout(60);
    const hover = await page.locator('.ed-hover').isVisible() ? await page.locator('.ed-hover').innerText() : '';
    await page.mouse.click(x, y);
    await page.waitForTimeout(80);
    const card = await page.locator('.ed-props h2').first().innerText().catch(() => '');
    // Free Play: a click on an empty spot asks what to put there (zone / character / item / task)
    const menu = await page.locator('.ed-place-menu').isVisible().catch(() => false);
    probes.push({cell: `${ix},${iy}`, hover, card, menu});
    // the first menu: «📍 Задание → …» puts a task of the first activity there
    if (menu && !menuTask) { await page.locator('.ed-place-menu button', {hasText: 'Задание'}).first().click(); menuTask = await page.locator('.ed-props h2').first().innerText(); }
  }
  await shot('2-card');
  if (!probes.some(p => p.menu) || !/^№1 /.test(menuTask)) throw new Error(`studio: map menu ${JSON.stringify({menuTask, menus: probes.filter(p => p.menu).length})}`);
  await page.evaluate(() => window.__map.closePopup());
  await page.locator('.ed-layer', {hasText: 'OSM'}).locator('input[type=checkbox]').uncheck();
  await page.waitForTimeout(600);
  await shot('3-objects-only');
  await page.evaluate(() => window.__map.setZoom(window.__map.getZoom() + 2));
  await page.waitForTimeout(800);
  await shot('4-objects-zoom');
  // Э2 step 2: texts on our map — at the middle zoom streets and places, close up house numbers; the game name always.
  const texts = {};
  // the town area (named streets, house numbers, the game name), around its middle
  await page.locator('.ed-area-list button, .ed-area-list a', {hasText: 'johannesplatz'}).first().click();
  await page.waitForTimeout(800);
  for (const z of [15, 17, 18]) {
    await page.evaluate(z => window.__map.setZoom(z), z);
    await page.waitForTimeout(900);
    texts[z] = JSON.parse(await page.locator('canvas.qg-texts').getAttribute('data-placed') || '{}');
    await shot(`7-texts-z${z}`);
  }
  console.log(`texts: ${JSON.stringify(texts)}`);
  // D-066 (experiment): the OpenFreeMap layer reads live vector tiles here (the runner has the internet). Reported,
  // not blocking: a free outside service may be down; the unit tests cover the decoding.
  await page.locator('.ed-layer', {hasText: 'Объекты участка'}).locator('input[type=checkbox]').uncheck(); // a click must reach OpenFreeMap
  await page.locator('.ed-layer', {hasText: 'OpenFreeMap'}).locator('input[type=checkbox]').check();
  const ofm = await page.waitForFunction(() => /OpenFreeMap: (объектов [\d\s ]+|не ответил)/.exec(document.querySelector('.ed-area-status')?.textContent || '')?.[0], null, {timeout: 30000})
    .then(h => h.jsonValue()).catch(() => 'no answer in 30 s');
  await shot('7b-ofm');
  const ofmCard = {};
  if (/объектов/.test(ofm)) {
    // a building of the OpenFreeMap layer in the left half of the view (the layer panel covers the right side)
    const at = await page.evaluate(() => {
      // the smallest shape there (a building, not a big landuse whose middle may lie outside it)
      const m = window.__map; const size = m.getSize(); let best = null, bestSize = Infinity;
      m.eachLayer(l => {
        if (l.options?.pane !== 'qg-ofm' || !l.getBounds) return;
        const b = l.getBounds(); const p = m.latLngToContainerPoint(b.getCenter());
        const a = m.latLngToContainerPoint(b.getNorthWest()), c = m.latLngToContainerPoint(b.getSouthEast());
        const area = Math.abs((c.x - a.x) * (c.y - a.y));
        if (area > 150 && area < bestSize && p.x > 60 && p.x < size.x * 0.45 && p.y > 60 && p.y < size.y - 60) { best = {x: p.x, y: p.y}; bestSize = area; }
      });
      const r = m.getContainer().getBoundingClientRect(); // page coordinates of the map itself (not its frame with the hint)
      return best && {x: r.left + best.x, y: r.top + best.y};
    });
    ofmCard.at = Boolean(at);
    if (at) {
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(300);
      const note = await page.locator('.ed-props .ed-obj-id').first().innerText().catch(() => '');
      ofmCard.ofm = /OpenFreeMap/.test(note);
      ofmCard.title = await page.locator('.ed-props h2').first().innerText().catch(() => '');
      ofmCard.contour = await page.locator('.ed-props button', {hasText: 'сюда по контуру'}).count();
    }
    await shot('7c-ofm-card');
  }
  console.log(`openfreemap: ${ofm} card ${JSON.stringify(ofmCard)}`);
  await page.locator('.ed-layer', {hasText: 'OpenFreeMap'}).locator('input[type=checkbox]').uncheck();
  await page.locator('.ed-layer', {hasText: 'Объекты участка'}).locator('input[type=checkbox]').check();
  if (!texts[17].street || !texts[18].house) throw new Error(`texts: streets or house numbers missing ${JSON.stringify(texts)}`);
  // The studio (owner «да» 2026-11-29): «Переменные» in the tree, tab «Логика» (Blockly), «Код JS», «▶ Играть» → report.
  const studio = {};
  await page.locator('.ed-left button', {hasText: 'Переменные'}).click();
  await page.locator('.ed-props button', {hasText: '+ Переменная'}).click();
  studio.vars = await page.locator('.ed-vars li').count();
  // item classes (2026-12-06): «+ Класс предметов», then «+ Экземпляр» in the class card — the instance sits under its class
  await page.locator('.ed-left button', {hasText: '+ Класс предметов'}).click();
  // owner 2026-12-06: a typed title and description survive picking icons
  await page.locator('.ed-props input').first().fill('Механические детали');
  await page.locator('.ed-props textarea').first().fill('Шестерёнки и пружины');
  await page.locator('.ed-icons button[aria-label="💎"]').click();
  await page.locator('.ed-icons button[aria-label="🗝️"]').click();
  // the free picture library (Fluent Emoji): the catalogue opens, the pictures load
  await page.locator('.ed-props button', {hasText: 'Все картинки'}).click();
  await page.waitForFunction(() => document.querySelectorAll('.ed-catalog button').length > 50, null, {timeout: 15000});
  studio.catalog = await page.locator('.ed-catalog button').count();
  studio.pictures = await page.evaluate(() => [...document.querySelectorAll('.ed-icons img.qg-emoji')].filter(i => i.complete && i.naturalWidth > 0).length);
  await shot('14a-emoji-catalog');
  if (studio.pictures < 5) throw new Error(`studio: emoji pictures did not load ${JSON.stringify(studio)}`);
  await page.locator('.ed-props button', {hasText: 'Свернуть картинки'}).click();
  studio.classTitle = await page.locator('.ed-props input').first().inputValue();
  studio.classText = await page.locator('.ed-props textarea').first().inputValue();
  if (studio.classTitle !== 'Механические детали' || studio.classText !== 'Шестерёнки и пружины') throw new Error(`studio: typing lost after an icon ${JSON.stringify(studio)}`);
  // «Справочник»: the item panel has «?» next to its fields, a short tip on hover, a link to #help/<topic>
  studio.help = await page.locator('.ed-props .help-q').count();
  studio.helpLink = await page.locator('.ed-props .help-q').first().getAttribute('href');
  // owner 2026-12-07: the tip floats inside the window, never cut by the panel's edge
  await page.locator('.ed-props .help-q').first().hover();
  studio.tip = await page.evaluate(() => { const r = document.querySelector('.help-tip')?.getBoundingClientRect(); return r ? {left: Math.round(r.left), right: Math.round(r.right), w: innerWidth} : null; });
  if (!studio.tip || studio.tip.left < 0 || studio.tip.right > studio.tip.w) throw new Error(`studio: the help tip is off the screen ${JSON.stringify(studio.tip)}`);
  await page.mouse.move(5, 5);
  await page.locator('.ed-props button', {hasText: '+ Экземпляр'}).click();
  studio.items = await page.locator('.ed-items li').count() - 1; // the class and one instance
  studio.instance = await page.locator('.ed-items li.ed-inst').count();
  if (studio.instance !== 1) throw new Error(`studio: no instance under its class ${JSON.stringify(studio)}`);
  await shot('14b-item-class');
  // Ink dialogue (owner 2026-12-06): a character, its dialogue typed, «▶ Проиграть» shows the answers
  await page.locator('.ed-left button', {hasText: '+ Персонаж'}).click();
  await page.locator('.ed-dialog textarea').fill('Страж: Стой!\n* [Я свой] Проходи.\n+ [Уйти]');
  await page.locator('.ed-dialog button', {hasText: 'Проиграть диалог'}).click();
  studio.dialog = await page.locator('.ed-dialog-play').innerText();
  await shot('14c-dialog');
  if (!/Стой!/.test(studio.dialog) || !/Я свой/.test(studio.dialog)) throw new Error(`studio dialog: ${JSON.stringify(studio.dialog)}`);
  if (studio.help < 3 || !/^#help\/[a-z-]+$/.test(studio.helpLink || '')) throw new Error(`studio help: ${JSON.stringify(studio)}`);
  await page.locator('.ed-tabs button', {hasText: 'Логика'}).click();
  await page.waitForSelector('.ed-logic .blocklySvg', {timeout: 60000});
  await page.waitForTimeout(1000);
  studio.toolbox = await page.locator('.ed-logic .blocklyToolboxCategory, .ed-logic .blocklyTreeRow').count();
  // K5: the «Библиотека» category opens its flyout with «Загрузить рецепт из файла»
  await page.locator('.ed-logic .blocklyToolboxCategory, .ed-logic .blocklyTreeRow', {hasText: 'Библиотека'}).first().click();
  await page.waitForTimeout(500);
  studio.library = await page.locator('.ed-logic .blocklyFlyoutButton', {hasText: 'Загрузить рецепт из файла'}).count();
  if (!studio.library) throw new Error('studio: the library category has no file button');
  await page.locator('.ed-logic .blocklyToolboxCategory, .ed-logic .blocklyTreeRow', {hasText: 'Библиотека'}).first().click();
  // П1 (owner 2026-12-06): the «Предметы» blocks come with their default choices in the slots (shadow pickers)
  await page.locator('.ed-logic .blocklyToolboxCategory, .ed-logic .blocklyTreeRow', {hasText: 'Предметы'}).first().click();
  await page.waitForTimeout(600);
  studio.itemFlyout = await page.locator('.ed-logic .blocklyFlyout .blocklyDraggable').count();
  await shot('15a-studio-items-flyout');
  if (studio.itemFlyout < 15) throw new Error(`studio: the items flyout is short ${JSON.stringify(studio)}`);
  await page.locator('.ed-logic .blocklyToolboxCategory, .ed-logic .blocklyTreeRow', {hasText: 'Предметы'}).first().click();
  await shot('15-studio-logic');
  // owner 2026-12-06: the blocks full screen (Esc leaves it) and «Скопировать для сценариста» (text instead of a screenshot)
  await page.locator('.ed-logic-tools button', {hasText: 'Во весь экран'}).click();
  studio.logicFull = await page.locator('.ed-logic.is-full').count();
  await shot('15b-studio-logic-full');
  await page.keyboard.press('Escape');
  studio.logicFullAfterEsc = await page.locator('.ed-logic.is-full').count();
  await page.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = async text => { window.__copied = text; }; }); // headless: no real clipboard
  await page.locator('.ed-logic-tools button', {hasText: 'Скопировать для сценариста'}).click();
  await page.waitForTimeout(500);
  const copied = await page.evaluate(() => window.__copied || document.querySelector('.ed-issues textarea')?.value || '');
  studio.logicCopy = /## Блоки на экране/.test(copied) && /## Объекты мира/.test(copied) && /## Мир на местности/.test(copied); // the whole quest (owner 2026-12-06)
  if (studio.logicFull !== 1 || studio.logicFullAfterEsc !== 0 || !studio.logicCopy) throw new Error(`studio logic tools: ${JSON.stringify({full: studio.logicFull, esc: studio.logicFullAfterEsc, copy: copied.slice(0, 120)})}`);
  // П3 (owner 2026-12-06): the quest may be written in code — switch, type, see the check, switch back
  await page.evaluate(() => { window.confirm = () => true; });
  await page.locator('.ed-tabs button', {hasText: 'Код JS'}).click();
  await page.locator('.ed-codetab button', {hasText: 'Вести квест кодом'}).click();
  // CodeMirror (stage A, 2026-12-11): the editor replaces the plain box; hints for the API and for ids inside strings
  await page.waitForSelector('.ed-code-cm .cm-content', {timeout: 30000});
  await page.locator('.ed-code-cm .cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.type('giv');
  await page.waitForSelector('.cm-tooltip-autocomplete', {timeout: 10000});
  studio.apiHint = (await page.locator('.cm-tooltip-autocomplete').innerText()).replace(/\s+/g, ' ').slice(0, 120);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('get("'); // context-aware: get() takes a variable — only the quest's variables are offered
  await page.keyboard.press('Control+Space');
  await page.waitForSelector('.cm-tooltip-autocomplete', {timeout: 10000});
  studio.idHint = (await page.locator('.cm-tooltip-autocomplete').innerText()).replace(/\s+/g, ' ').slice(0, 160);
  await shot('15b-studio-code-hints');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('onStart(function () { signal("alarm", 1); });\nonSignal("alarm", function (d) { log(d); });');
  await page.waitForTimeout(1200);
  console.log(`code hints: api «${studio.apiHint}» · ids «${studio.idHint}»`);
  if (!/give/.test(studio.apiHint) || !studio.idHint) throw new Error(`code editor hints: ${JSON.stringify({api: studio.apiHint, ids: studio.idHint})}`);
  studio.codeStatus = await page.locator('.ed-code-status').innerText();
  await shot('15c-studio-code-mode');
  await page.locator('.ed-tabs button', {hasText: 'Логика'}).click();
  studio.logicIsCode = await page.locator('.ed-code-only').count();
  await page.locator('.ed-tabs button', {hasText: 'Код JS'}).click();
  await page.locator('.ed-codetab button', {hasText: 'Вернуться к кубикам'}).click();
  if (!/Код в порядке: обработчиков событий — 2/.test(studio.codeStatus) || studio.logicIsCode !== 1) throw new Error(`studio code mode: ${JSON.stringify({status: studio.codeStatus, logic: studio.logicIsCode})}`);
  await page.locator('.ed-tabs button', {hasText: 'Логика'}).click();
  await page.locator('.ed-tabs button', {hasText: 'Код JS'}).click();
  await page.waitForSelector('.ed-codetab pre, .ed-codetab .cm-editor', {timeout: 30000});
  studio.codeTab = await page.locator('.ed-codetab pre, .ed-codetab .cm-editor').count(); // the generated code, read-only
  await page.locator('.ed-bar button', {hasText: 'Играть'}).click();
  await page.waitForTimeout(2000);
  studio.report = (await page.locator('.ed-issues').innerText()).replace(/\s+/g, ' ').slice(0, 160);
  await shot('16-studio-report');
  await page.locator('.ed-tabs button', {hasText: 'Карта'}).click();
  // K3.2: Leaflet-Geoman — draw a rectangle → a new zone in the tree; «+ Зона» adds a circle zone
  await page.waitForSelector('.ed-map[data-draw="1"]', {timeout: 60000});
  // K3.2 helpers: full screen button, overview map in the corner
  await page.waitForSelector('.ed-map .leaflet-control-minimap', {timeout: 30000});
  studio.fullscreen = await page.locator('.ed-map .leaflet-control-zoom-fullscreen, .ed-map .fullscreen-icon').count();
  if (!studio.fullscreen) throw new Error('studio: no full screen button');
  await page.evaluate(() => window.__map.closePopup());
  await page.locator('.ed-left button', {hasText: '+ Зона'}).click();
  // the rectangle tool is there; a drawn rectangle (Geoman «pm:create») becomes a zone of that form. Clicks of the tool
  // land on whatever lies under them (objects, markers), so the shape is handed over the way Geoman hands it over.
  studio.drawTool = await page.locator('.ed-map .leaflet-pm-icon-rectangle').count();
  await page.evaluate(() => {
    const m = window.__map, c = m.getCenter(), d = 0.0008;
    m.fire('pm:create', {shape: 'Rectangle', layer: window.L.rectangle([[c.lat - d, c.lng - d * 1.5], [c.lat + d, c.lng + d * 1.5]])});
  });
  // owner 2026-12-06: a drawn form asks what it is; the selected zone may take the form instead
  await page.waitForSelector('.ed-place-menu', {timeout: 5000});
  studio.drawMenu = await page.locator('.ed-place-menu b').innerText();
  studio.replace = await page.locator('.ed-place-menu button', {hasText: 'Заменить форму'}).count();
  await page.locator('.ed-place-menu button', {hasText: 'Зону'}).click();
  await page.waitForTimeout(800);
  studio.zones = await page.locator('.ed-left li', {hasText: 'Зона'}).count();
  studio.zoneCard = (await page.locator('.ed-props').innerText()).replace(/\s+/g, ' ').slice(0, 120);
  await shot('17-studio-zones');
  console.log(`studio: ${JSON.stringify(studio)}`);
  if (studio.zones !== 2 || !/нарисованной форме/.test(studio.zoneCard) || !/эту форму/.test(studio.drawMenu) || studio.replace !== 1) throw new Error(`studio zones: ${JSON.stringify(studio)}`);
  // owner's video 2026-12-11: an edit committed on blur (the GPS margin) must not swallow the click on another zone
  {
    const zoneRows = page.locator('.ed-left ol.ed-items').nth(0).locator('li button.ed-task-main');
    const titles = await zoneRows.allInnerTexts();
    await zoneRows.nth(0).click();
    await page.locator('.ed-props input[type=number]').first().fill('9');
    await zoneRows.nth(1).click();
    studio.afterBlur = await page.locator('.ed-props h2').first().innerText();
    if (!studio.afterBlur.includes(titles[1].split('\n')[1] || titles[1])) throw new Error(`studio: a click after an edit was lost ${JSON.stringify({titles, after: studio.afterBlur})}`);
  }
  // the same «Место» block everywhere: the zone has coordinates and «Править форму на карте»
  studio.placeBlock = await page.locator('.ed-props .ed-place-block').count();
  if (!studio.placeBlock) throw new Error(`studio: no «Место» block ${JSON.stringify(studio)}`);
  // K4: a second character (the first came with the dialogue step and says «💬 диалог»; a new one has no buttons — QA 2026-12-06)
  await page.locator('.ed-left button', {hasText: '+ Персонаж'}).click();
  studio.chars = await page.locator('.ed-left li', {hasText: /Персонаж \d/}).count();
  studio.dialogMark = await page.locator('.ed-left li', {hasText: '💬 диалог'}).count();
  if (studio.dialogMark !== 1) throw new Error(`studio dialog mark: ${JSON.stringify(studio)}`);
  if (studio.chars !== 2) throw new Error(`studio chars: ${JSON.stringify(studio)}`);
  // D-050: «Мини-игры» — a new one, its look, and «👁 Как увидит игрок» opens the player's overlay right in the editor
  await page.locator('.ed-left button', {hasText: 'Мини-игры'}).click();
  await page.locator('.ed-props button', {hasText: '+ Мини-игра'}).click();
  await page.locator('.ed-props .ed-mini input').first().fill('Соедини руны');
  await page.locator('.ed-props .ed-mini input').first().dispatchEvent('change');
  await page.locator('.ed-props button', {hasText: 'Как увидит игрок'}).click();
  await page.locator('.ed-mini-preview .ph-mini-frame').waitFor({timeout: 15000});
  studio.miniPreview = await page.locator('.ed-mini-preview .ph-mini-head b').innerText();
  await shot('18-studio-minigame-preview');
  await page.locator('.ed-mini-preview button', {hasText: 'Закрыть'}).click();
  studio.miniLeft = await page.locator('.ed-mini-preview').count();
  if (studio.miniPreview !== 'Соедини руны' || studio.miniLeft) throw new Error(`studio minigame: ${JSON.stringify(studio)}`);
  // менеджер участков: connected cards, the catalogue with a search, connect one more
  await page.locator('.ed-left button', {hasText: 'Участок карты'}).click();
  studio.areaCards = await page.locator('.ed-props .ed-area-card').count();
  studio.areaTotal = await page.evaluate(() => window.areaTotal);
  await page.locator('.ed-props input[type=search]').fill('zzzz-nothing');
  studio.areaNoMatch = await page.locator('.ed-props .ed-area-card').count();
  await page.locator('.ed-props input[type=search]').fill('');
  if (studio.areaTotal > 1) {
    await page.locator('.ed-props button', {hasText: 'Подключить к квесту'}).first().click();
    await page.waitForTimeout(1500);
    studio.areaConnected = await page.locator('.ed-props button', {hasText: 'Отключить'}).count();
  }
  await shot('20-studio-areas');
  if (studio.areaCards !== studio.areaTotal || studio.areaNoMatch !== Math.max(1, studio.areaTotal - 1)
    || (studio.areaTotal > 1 && studio.areaConnected !== studio.areaTotal)) throw new Error(`area manager: ${JSON.stringify(studio)}`);
  // Free Play stage 3: the fog layer draws canvas tiles with the explored cells cut out
  studio.fog = await page.evaluate(async () => {
    const {createFogLayer} = await import('/map/foglayer.js');
    const {newFog, fogVisit} = await import('/engine/fog.js');
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:300px;z-index:9999';
    document.body.append(div);
    const p = {lat: 50.98, lon: 11.03};
    const m = window.L.map(div).setView([p.lat, p.lon], 17);
    const fog = newFog(true); fogVisit(fog, p);
    createFogLayer(window.L, m).set(fog);
    await new Promise(r => setTimeout(r, 500));
    const tiles = [...div.querySelectorAll('canvas')];
    // the centre pixel of the visit is open (transparent), a far corner is dark
    const c = tiles.map(t => t.getContext('2d'));
    const alpha = (x, y) => { for (const t of tiles) { const r = t.getBoundingClientRect(); if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return t.getContext('2d').getImageData(x - r.left, y - r.top, 1, 1).data[3]; } return -1; };
    const out = {tiles: c.length, centre: alpha(150, 150), corner: alpha(2, 2)};
    m.remove(); div.remove();
    return out;
  });
  if (!(studio.fog.tiles > 0 && studio.fog.centre === 0 && studio.fog.corner > 150)) throw new Error(`fog layer: ${JSON.stringify(studio.fog)}`);
  // Free Play stage 4: «Панель игрока» — a new indicator shows in the preview
  await page.locator('.ed-left button', {hasText: 'Панель игрока'}).click();
  await page.locator('.ed-props button', {hasText: '+ Показатель'}).click();
  studio.hud = await page.locator('.ed-props .ed-hud-preview .ph-ind').count();
  await shot('19-studio-hud');
  if (studio.hud !== 1) throw new Error(`studio hud: ${JSON.stringify(studio)}`);
  // Free Play stage 2: «+ Активность» → its own task and finish «провалена»; activities stay separate in the tree
  const actsBefore = await page.locator('.ed-act').count();
  await page.locator('.ed-left button', {hasText: '+ Активность'}).click();
  studio.actPanel = await page.locator('.ed-props h2').first().innerText();
  const act = page.locator('.ed-act').last();
  await act.locator('button', {hasText: '+ Добавить задание'}).click();
  await act.locator('button', {hasText: '+ Финал'}).click();
  await page.locator('.ed-props [role=radio]', {hasText: 'провалена'}).click();
  studio.acts = await page.locator('.ed-act').count();
  studio.actTasks = await page.locator('.ed-act').last().locator('li').count();
  studio.actFinish = (await page.locator('.ed-act').last().locator('.ed-finish').innerText()).replace(/\s+/g, ' ');
  await shot('18-studio-activities');
  if (studio.acts !== actsBefore + 1 || !studio.actPanel.startsWith('Активность') || studio.actTasks !== 1 || !/провалена/.test(studio.actFinish)) {
    throw new Error(`studio activities: ${JSON.stringify(studio)}`);
  }
  // K3.3: the area panel estimates the visible map with Broker's manifest (never orders anything in CI)
  await page.locator('.ed-left button', {hasText: 'Участок карты'}).click();
  await page.locator('.ed-props button', {hasText: 'Взять видимую часть карты'}).click();
  await page.waitForFunction(() => /Площадь ≈|Не получилось/.test(document.querySelector('.ed-props')?.textContent || ''), null, {timeout: 30000});
  const panelText = (await page.locator('.ed-props').innerText()).replace(/\s+/g, ' ');
  studio.areaPanel = panelText.slice(Math.max(0, panelText.search(/Площадь ≈|Не получилось/)), panelText.search(/Площадь ≈|Не получилось/) + 260);
  console.log(`area panel: ${studio.areaPanel}`);
  if (!/Площадь ≈/.test(studio.areaPanel)) throw new Error(`area panel: ${studio.areaPanel}`);
  if (studio.vars !== 1 || studio.items !== 1 || !studio.toolbox || !studio.codeTab || !/Отчёт сборки/.test(studio.report)) throw new Error(`studio: ${JSON.stringify(studio)}`);
  const studioErrors = await page.locator('.ed-render-error').allInnerTexts();
  if (studioErrors.length) throw new Error(`studio: editor errors ${studioErrors.join(' | ')}`);
  const status = await page.locator('.ed-area-status').innerText();
  const credit = await page.locator('.leaflet-control-attribution').innerText();
  const editor = await editorCheck(browser, base, errors);
  const lab = await labCheck(browser, base, shot, errors);
  const minigame = await minigameCheck(browser, base, errors);
  const lineZone = await lineZoneCheck(browser, base, errors);
  await browser.close();
  server.close();
  const report = {status, credit, probes, texts, studio, editor, lab, minigame, lineZone, errors};
  writeFileSync(join(OUT, 'probes.json'), assertSafe(JSON.stringify(report, null, 2)) + '\n');
  console.log(`status: ${status}; probes with a card: ${probes.filter(p => p.card).length}/${probes.length}; page errors: ${errors.length}`);
  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`);
}

// The block editor (#script, demo quest): Blockly from its CDN, the game blocks, «Показать код JS», every toolbox block
// gives ES5 code the sandbox accepts, «Играть» → the lab plays the edited script.
async function editorCheck(browser, base, errors) {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}, deviceScaleFactor: 1});
  page.on('pageerror', e => errors.push(`editor: ${e}`));
  const shot = name => page.screenshot({path: join(OUT, `${name}.png`)});
  await page.goto(`${base}/#script`);
  await page.waitForSelector('#script[data-ready="1"]', {timeout: 60000});
  await page.waitForTimeout(3000);
  await shot('12-editor');
  await page.locator('#script button', {hasText: 'Показать код JS'}).click();
  const code = await page.locator('#script .se-code').innerText();
  await shot('13-editor-code');
  // every block of the toolbox → JavaScript → the sandbox's parser
  const blocks = await page.evaluate(async () => {
    const {inspectScript} = await import('/engine/script.js');
    const {toolbox} = await import('/editor/blocks.js');
    const js = window.javascript.javascriptGenerator;
    const types = toolbox().contents.flatMap(c => c.contents || []).map(b => b.type).filter(Boolean);
    const bad = [];
    for (const type of types) {
      const ws = new Blockly.Workspace();
      js.init(ws);
      const b = ws.newBlock(type);
      let c = js.blockToCode(b);
      if (Array.isArray(c)) c = `var __x = ${c[0]};\n`;
      if (type === 'controls_flow_statements') c = `while (false) {\n${c}}\n`; // break / continue live inside a loop
      const wrapped = type.startsWith('qg_on_') ? c : `onStart(function (step) {\n${c}});\n`;
      const full = js.finish(wrapped);
      const r = inspectScript(full);
      if (!r.ok) bad.push(`${type}: ${r.error.message}`);
      ws.dispose();
    }
    return {count: types.length, bad};
  });
  console.log(`editor: code ${code.length} chars; blocks ${blocks.count}, not ES5: ${blocks.bad.length}`);
  for (const b of blocks.bad) console.log(`  ${b}`);
  await page.locator('#script .ed-bar button', {hasText: 'Играть'}).click();
  await page.waitForTimeout(3000);
  // «Играть» = build + robot + logic check: the demo should be clean; any finding is printed (and still playable)
  const findings = await page.locator('#script .se-findings li').allInnerTexts();
  for (const f of findings) console.log(`  finding: ${f}`);
  await shot('14-editor-report');
  if (findings.length) await page.locator('#script .se-report-actions button', {hasText: 'Всё равно играть'}).click();
  await page.waitForSelector('.phone', {timeout: 60000});
  const playing = await page.evaluate(() => location.hash);
  await page.close();
  if (!/onStart\(function/.test(code) || !/onDone\("t1"/.test(code)) throw new Error(`editor: unexpected code ${code.slice(0, 200)}`);
  if (blocks.bad.length) throw new Error(`editor: blocks give code the sandbox refuses: ${blocks.bad.join(' | ')}`);
  if (playing !== '#lab') throw new Error(`editor: «Играть» went to ${playing}`);
  if (findings.some(f => f.startsWith('❌'))) throw new Error(`editor: the demo has errors: ${findings.join(' | ')}`);
  return {codeChars: code.length, blocks: blocks.count, playing, findings};
}

// The real app at #lab: the demo quest on the real area; one virtual player walks to the first place and confirms.
async function labCheck(browser, base, shotOf, errors) {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}, deviceScaleFactor: 1});
  page.on('pageerror', e => errors.push(`lab: ${e}`));
  await page.goto(`${base}/#lab`);
  await page.waitForSelector('.phone', {timeout: 60000});
  await page.waitForTimeout(2500);
  const shot = name => page.screenshot({path: join(OUT, `${name}.png`)});
  // Free Play (owner 2026-12-06): no «Начать квест» — the world starts by itself, the game map loads in the background
  const startBtn = await page.locator('.phone button', {hasText: 'Начать квест'}).count();
  await page.locator('.phone .ph-packline').waitFor({state: 'detached', timeout: 60000});
  const packJournal = await page.locator('.lab-log').innerText();
  await shot('10-pack-ready');
  console.log(`pack: start button ${startBtn}; journal has the pack: ${/КБ|МБ/.test(packJournal)}`);
  if (startBtn || !/КБ|МБ/.test(packJournal)) throw new Error(`pack: start button ${startBtn}, journal ${packJournal.slice(0, 200)}`);
  const label = page.locator('.lab-zone-label', {hasText: 'Сбор у Каменного'}).first();
  await label.waitFor({timeout: 10000});
  const b = await label.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y - 8); // the label hangs just below the place
  await page.locator('.lab-time button', {hasText: '×60'}).click();
  let here = false;
  for (let i = 0; i < 40 && !here; i++) { await page.waitForTimeout(500); here = await page.locator('.phone').getByText('Вы на месте').isVisible(); }
  await shot('5-lab-arrived');
  if (here) await page.locator('.phone .ph-here button').click();
  await page.waitForTimeout(500);
  const phone = (await page.locator('.phone .ph-body').innerText()).slice(0, 300);
  await page.locator('.lab-controls button', {hasText: 'GPS:'}).click();
  await page.waitForTimeout(3000);
  await shot('6-lab-choice');
  // Lost clicks (scenario department 2026-12-06): 30 presses on the phone, each held over a redraw (the lab redraws
  // twice a second, time ×60) — every press switches the tab exactly once
  // interface sounds (owner 2026-12-06): the toggle is there and the files are served
  const sound = await page.evaluate(async () => ({toggle: Boolean(document.querySelector('.lab-sound')),
    file: (await fetch('/assets/sounds/select_001.mp3')).ok, picture: (await fetch('/assets/emoji/1f4e6.svg')).ok}));
  if (!sound.toggle || !sound.file || !sound.picture) throw new Error(`lab sound: ${JSON.stringify(sound)}`);
  // stage 5a-2: the player's page loads in a browser (its whole module graph) and shows the code form
  const playPage = await page.evaluate(async () => { const m = await import('/play.js'); const box = document.createElement('div');
    m.playView(box, {leaflet: null}).open(''); return {view: typeof m.playView, form: Boolean(box.querySelector('.play-code'))}; });
  if (playPage.view !== 'function' || !playPage.form) throw new Error(`play page: ${JSON.stringify(playPage)}`);
  // stage 5a: a team ping from the phone — the banner «пока никто не видел» shows on the phone
  // the ping buttons live on the map tab only (owner 2026-12-11); the lab phone has the map tab when a map is shown
  await page.locator('.phone .ph-tabs button', {hasText: 'Карта'}).click();
  await page.locator('.phone .ph-pingbar button[title="сюда"]').click();
  await page.waitForTimeout(400);
  const pinged = await page.locator('.phone .ph-ping-banner.is-mine').count();
  await shot('20b-lab-ping');
  if (!pinged) throw new Error('lab ping: no banner on the phone');
  let lost = 0;
  for (let i = 0; i < 30; i++) {
    const want = i % 2 ? 'Сейчас' : 'Дневник';
    // a redraw may replace the tab bar at this very moment: look again (the press itself is what is tested)
    let b = null;
    for (let k = 0; k < 20 && !b; k++) { b = await page.locator('.phone .ph-tabs button', {hasText: want}).boundingBox().catch(() => null); if (!b) await page.waitForTimeout(50); }
    if (!b) throw new Error(`lost clicks: no tab «${want}»`);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.waitForTimeout(120);
    const on = await page.locator('.phone .ph-tabs button[aria-selected="true"]').innerText();
    if (on.trim() !== want) lost++;
  }
  console.log(`lab presses: 30, lost ${lost}`);
  if (lost) throw new Error(`lab: ${lost} of 30 held presses lost`);
  // 2026-12-05: the selected player's state and the scenarist's report tools are on the lab's right side
  const statePanel = (await page.locator('.lab-state').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const shareTools = await page.locator('.lab-share button').count();
  console.log(`lab state: ${statePanel.slice(0, 160)} · share buttons: ${shareTools}`);
  if (!/Переменные/.test(statePanel) || shareTools < 2) throw new Error(`lab diagnostics: ${statePanel} / ${shareTools}`);
  // Э2 step 3: the player's map in the phone — our map, texts, layers menu, size.
  await page.locator('.phone .ph-tabs button', {hasText: 'Карта'}).click();
  await page.waitForTimeout(2000);
  const pmap = {};
  pmap.normal = JSON.parse(await page.locator('.phone canvas.qg-texts').getAttribute('data-placed') || '{}');
  pmap.me = await page.locator('.phone .pmap-me').count();
  // owner 2026-12-11: «Ко мне» and «Слои» are in the toolbar with the signals, nothing floats over the map
  pmap.tools = await page.locator('.phone .ph-pingbar [data-tool="me"], .phone .ph-pingbar [data-tool="layers"]').count();
  pmap.overMap = await page.locator('.phone .pmap-tools').count();
  await shot('8-phone-map');
  await page.locator('.phone .ph-pingbar [data-tool="layers"]').click();
  await page.locator('.phone .pmap-size button', {hasText: 'А+'}).click();
  // D-063: the picture is a choice in ⚙️ now — «no picture, our map only»
  await page.locator('.phone .pmap-row', {hasText: 'Без подложки'}).locator('input').check();
  await page.waitForTimeout(1200);
  pmap.large = JSON.parse(await page.locator('.phone canvas.qg-texts').getAttribute('data-placed') || '{}');
  pmap.scale = await page.locator('.phone .pmap').evaluate(e => e.style.getPropertyValue('--pm-scale'));
  await shot('9-phone-map-large');
  await page.locator('.phone .ph-pingbar [data-tool="layers"]').click();
  console.log(`phone map: ${JSON.stringify(pmap)}`);
  if (!pmap.me || pmap.scale !== '1.3' || pmap.tools !== 2 || pmap.overMap) throw new Error(`phone map: ${JSON.stringify(pmap)}`);
  // scenarist's report 2026-12-12: on the «Карта» tab a popup's window stayed under the map. A popup (as the screen draws
  // it) must be on top: its button is what a press at its centre hits.
  const popupOnTop = await page.evaluate(() => {
    const root = document.querySelector('.phone'); const pop = document.createElement('div');
    pop.className = 'ph-popup'; pop.innerHTML = '<div class="ph-popup-card"><p>Проверка</p><div class="ph-popup-foot"><button class="button primary">OK</button></div></div>';
    root.append(pop);
    const ok = pop.querySelector('button'), r = ok.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const out = ok.contains(hit) ? 'ok' : `covered by ${hit?.className}`;
    pop.remove();
    return out;
  });
  console.log(`popup over the phone map: ${popupOnTop}`);
  if (popupOnTop !== 'ok') throw new Error(`popup over the phone map: ${popupOnTop}`);
  const players = await page.locator('.lab-players').innerText();
  // Without a connection: reload → the app from the service worker, the area from the pack, the game where it was.
  await page.waitForTimeout(2500); // the lab saves its state every 2 s
  const sw = await page.evaluate(async () => Boolean(await navigator.serviceWorker?.getRegistration()));
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForSelector('.phone', {timeout: 30000});
  await page.waitForTimeout(3000);
  const offline = {sw, players: (await page.locator('.lab-players').innerText()).replace(/\s+/g, ' ').slice(0, 80),
    objects: await page.locator('.leaflet-overlay-pane canvas, .lab-map canvas').count(), packReady: await page.locator('.phone .ph-pack-ok').count()};
  await page.locator('.phone .ph-tabs button', {hasText: 'Сейчас'}).click().catch(() => {});
  offline.phone = (await page.locator('.phone .ph-body').innerText()).replace(/\s+/g, ' ').slice(0, 120);
  await shot('11-offline-reload');
  await page.context().setOffline(false);
  console.log(`offline reload: ${JSON.stringify(offline)}`);
  if (!/Две тропы|Читающ|Хранилищ/.test(offline.phone)) throw new Error(`offline reload lost the game: ${JSON.stringify(offline)}`);
  await page.close();
  console.log(`lab: arrived ${here}; phone: ${phone.replace(/\s+/g, ' ').slice(0, 120)}`);
  if (!here) throw new Error('lab: the virtual player never arrived at the first place');
  return {arrived: here, phone, players, pmap, offline};
}

// D-024: a mini-game of Simon Tatham's collection (WebAssembly) in a phone-sized frame — it loads, a move reaches the
// game as progress, a solved puzzle reaches the game as «solved» (the collection's own «Solve» presses the end here).
// Owner's video 2026-12-11: with a titled line zone the map failed on every redraw and the properties panel stayed on
// the old zone. Switching zones must switch the panel, with no editor error shown.
async function lineZoneCheck(browser, base, errors) {
  const page = await browser.newPage({viewport: {width: 1440, height: 860}, deviceScaleFactor: 1});
  page.on('pageerror', e => errors.push(`line zone: ${e}`));
  await page.goto(`${base}/harness.html?line`);
  await page.waitForFunction(() => window.ready === true || window.failed, null, {timeout: 60000});
  const rows = page.locator('.ed-left ol.ed-items').nth(0).locator('li button.ed-task-main');
  const seen = [];
  for (const i of [0, 1, 0, 1]) { await rows.nth(i).click(); await page.waitForTimeout(200); seen.push(await page.locator('.ed-props h2').first().innerText()); }
  const text = await page.locator('.ed-map textPath').count();
  // owner's video 2026-12-12: a field edited, then the zone's pin dragged — the drag works and the edit stays
  await page.evaluate(() => window.__map.setView([50.9799, 11.0297], 18));
  await page.waitForTimeout(500);
  const coords = () => page.locator('.ed-props input[aria-label]').evaluateAll(els => els.map(e => e.value).find(v => /^\d+\.\d+, \d+\.\d+$/.test(v)));
  const before = await coords();
  await page.locator('.ed-props input[type=number]').first().fill('7');
  const pin = await page.locator('.leaflet-marker-icon[title="Дверь"]').boundingBox();
  await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(pin.x + pin.width / 2 + i * 8, pin.y + pin.height / 2 + i * 4); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await coords();
  const margin = await page.locator('.ed-props input[type=number]').evaluateAll(els => els.map(e => e.value));
  const renderErrors = await page.locator('.ed-render-error').allInnerTexts();
  await page.screenshot({path: join(OUT, '32-line-zone.png')});
  // scenarist's QA 2026-12-12: ten drags in a row — after each the pin, the zone's circle and the saved coordinates agree.
  // The layer panel (taller since D-066) must not lie over the pin's way: fold it first.
  if (await page.locator('.ed-layers-head[aria-expanded="true"]').count()) await page.locator('.ed-layers-head').click();
  const drags = [];
  for (let k = 0; k < 10; k++) {
    const bb = await page.locator('.leaflet-marker-icon[title="Дверь"]').boundingBox();
    const dx = (k % 2 ? -1 : 1) * 40, dy = 12;
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(bb.x + bb.width / 2 + dx * i / 6, bb.y + bb.height / 2 + dy * i / 6); await page.waitForTimeout(25); }
    // while dragged the circle follows its pin (live feedback; owner's video 2026-12-12)
    const midFollows = await page.evaluate(() => {
      const r6 = ll => `${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}`;
      let pin = null; const centres = [];
      window.__map.eachLayer(l => { if (l.options?.title === 'Дверь' && l.getLatLng) pin = r6(l.getLatLng()); if (l.getRadius) centres.push(r6(l.getLatLng())); });
      return centres.filter(c => c === pin).length === 2;
    });
    await page.mouse.up();
    await page.waitForTimeout(300);
    drags.push(await page.evaluate(midFollows => ({midFollows, ...(() => {
      const r6 = ll => `${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}`;
      let pin = null; const centres = [];
      window.__map.eachLayer(l => {
        if (l.options?.title === 'Дверь' && l.getLatLng) pin = r6(l.getLatLng());
        if (l.getRadius && !l.options.dashArray) centres.push(r6(l.getLatLng()));
      });
      const saved = [...document.querySelectorAll('.ed-props input')].map(e => e.value).find(v => /^\d+\.\d+, \d+\.\d+$/.test(v));
      const s6 = saved ? saved.split(', ').map(Number).map(n => n.toFixed(6)).join(',') : null;
      return {pinIsCircle: centres.includes(pin), savedIsPin: s6 === pin, pin};
    })()}), midFollows));
  }
  // owner's video 2026-12-12: after the map was panned north the pin slipped under the zone's circle (negative z-index)
  await page.evaluate(() => window.__map.setView([50.9760, 11.0297], 18));
  for (let i = 0; i < 12; i++) await page.evaluate(() => window.__map.panBy([0, -100], {animate: false}));
  // the pans may carry the pin out of the window (elementFromPoint → null: the flaky «undefined» of 13.12) — bring it
  // back to the map's centre with one more pan, still a pan, before looking what is on top of it
  await page.evaluate(() => {
    const el = document.querySelector('.leaflet-marker-icon[title="Дверь"]'); if (!el) return;
    const r = el.getBoundingClientRect(), m = window.__map.getContainer().getBoundingClientRect();
    window.__map.panBy([r.x + r.width / 2 - (m.x + m.width / 2), r.y + r.height / 2 - (m.y + m.height / 2)], {animate: false});
  });
  await page.waitForTimeout(300);
  const pinOnTop = await page.evaluate(() => {
    const el = document.querySelector('.leaflet-marker-icon[title="Дверь"]'); if (!el) return 'no pin';
    const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return el.contains(hit) ? 'pin' : `${hit?.tagName} (z ${el.style.zIndex})`;
  });
  const pins = drags.map(d => d.pin);
  const dragsOk = drags.every(d => d.pinIsCircle && d.savedIsPin && d.midFollows) && new Set(pins).size === pins.length;
  const out = {seen, renderErrors, text, moved: Boolean(before && after && before !== after), marginKept: margin.includes('7'),
    drags: drags.map(d => (d.pinIsCircle && d.savedIsPin && d.midFollows ? 'ok' : `pin=circle ${d.pinIsCircle}, saved=pin ${d.savedIsPin}, follows ${d.midFollows}`)), dragsOk, pinOnTop}; // no coordinates in the report
  console.log(`line zone: ${JSON.stringify(out)}`);
  await page.close();
  if (seen.join('|') !== '◎ Терминал|◎ Дверь|◎ Терминал|◎ Дверь' || renderErrors.length || !text) throw new Error(`line zone: ${JSON.stringify(out)}`);
  if (!out.moved || !out.marginKept) throw new Error(`line zone drag after an edit: ${JSON.stringify(out)}`);
  if (!dragsOk) throw new Error(`ten drags: ${JSON.stringify(out.drags)}`);
  if (pinOnTop !== 'pin') throw new Error(`pin under the shapes after panning north: ${pinOnTop}`);
  return out;
}

async function minigameCheck(browser, base, errors) {
  const page = await browser.newPage({viewport: {width: 390, height: 780}, deviceScaleFactor: 2});
  page.on('pageerror', e => errors.push(`minigame: ${e}`));
  await page.goto(`${base}/harness.html`);
  await page.evaluate(async () => {
    const {syncMinigame} = await import('/player/minigame.js');
    document.body.innerHTML = '<div id="ph" style="position:relative;width:390px;height:740px"></div>';
    window.acts = [];
    // the scenarist's look (D-050): title, rules, colours — the colours through the collection's own palette override
    syncMinigame(document.getElementById('ph'), {name: 'взлом', kind: 'net', params: '3x3', seed: '42', save: null,
      title: 'Восстанови контур', rules: 'Замкни контур.', colours: {bg: '#203040', lit: '#ffaa00'}}, ev => window.acts.push(ev));
  });
  const frame = page.frameLocator('.ph-mini-frame');
  await frame.locator('#puzzlecanvas').waitFor({timeout: 30000});
  await page.waitForFunction(() => document.querySelector('.ph-mini-state')?.textContent === '', null, {timeout: 30000});
  const size = await frame.locator('#puzzlecanvas').boundingBox();
  await page.screenshot({path: join(OUT, '30-minigame-net.png')});
  const title = await page.locator('.ph-mini-head b').textContent();
  const corner = await frame.locator('#puzzlecanvas').evaluate(c => Array.from(c.getContext('2d').getImageData(2, 2, 1, 1).data.slice(0, 3)));
  if (title !== 'Восстанови контур' || corner.join() !== '32,48,64') throw new Error(`minigame look: title «${title}», corner ${corner}`);
  await page.mouse.click(size.x + size.width / 2, size.y + size.height / 2); // a move (the box is in page coordinates)
  await frame.locator('#solve').evaluate(b => b.click()); // hidden from the player; the check presses it
  await page.waitForFunction(() => window.acts.some(a => a.type === 'minigame-end'), null, {timeout: 15000});
  await page.screenshot({path: join(OUT, '31-minigame-solved.png')});
  const acts = await page.evaluate(() => window.acts.map(a => a.type === 'minigame-save' ? {type: a.type, size: a.save.length} : a));
  const out = {canvas: [Math.round(size.width), Math.round(size.height)], corner, acts};
  console.log(`minigame: ${JSON.stringify(out)}`);
  if (!acts.some(a => a.type === 'minigame-end' && a.result === 'solved') || size.width < 100) throw new Error(`minigame: ${JSON.stringify(out)}`);
  await page.close();
  return out;
}

const result = await stats();
if (process.argv.includes('--shots')) await shots();
console.log(`OK ${result.map(a => a.id).join(', ')}`);

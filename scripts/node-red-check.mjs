// Quest Game palette in a REAL Node-RED (the owner's version), run by .github/workflows/node-red-check.yml — the
// developer's sandbox cannot install Node-RED. Node-RED must already be running on 127.0.0.1:1880 with the packed
// palette installed. Checks: the 7 blocks load; the example scheme deploys; every block's edit window opens and
// closes without errors; adding an output keeps the wires; the editor's own export converts to the demo quest.
// Writes reports/nodered/report.json and screenshots. Exit code 1 on any failure.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright';

const BASE = 'http://127.0.0.1:1880';
const OUT = new URL('../reports/nodered/', import.meta.url);
mkdirSync(OUT, {recursive: true});
const {nodeRedToQuest, keepPlaces} = await import('../public/quest/nodered.js');
const {validateQuest} = await import('../public/quest/format.js');
const {demoQuest} = await import('../public/engine/demo.js');
const example = JSON.parse(readFileSync(new URL('../nodered/examples/demo-stone-forest.json', import.meta.url), 'utf8'));
const demo = demoQuest({west: 11, south: 50.97, east: 11.04, north: 50.99});

const report = {at: new Date().toISOString(), checks: []};
// Coordinates never go into the report (CLAUDE.md: no exact coordinates in Git): numbers with 4+ decimals are masked.
const mask = v => String(v).replace(/-?\d{1,3}\.\d{4,}/g, '#.####');
const check = (name, pass, detail = '') => { detail = mask(detail); report.checks.push({name, pass: Boolean(pass), detail: String(detail).slice(0, 2000)}); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${String(detail).slice(0, 300)}` : ''}`); };
const edgeKey = e => `${e.from}>${e.to}|${JSON.stringify(e.when ?? null)}|${JSON.stringify(e.do ?? null)}`;
const sameAsDemo = q => {
  const a = q.edges.map(edgeKey).sort().join('\n');
  const b = demo.edges.map(edgeKey).sort().join('\n');
  return a === b && q.nodes.map(n => n.id).sort().join() === demo.nodes.map(n => n.id).sort().join();
};

try {
  const settings = await (await fetch(`${BASE}/settings`)).json();
  report.nodeRed = settings.version;
  check('node-red runs', Boolean(settings.version), settings.version);

  const list = await (await fetch(`${BASE}/nodes`, {headers: {Accept: 'application/json'}})).json();
  const ours = list.filter(s => s.module === 'node-red-contrib-quest-game');
  const types = ours.flatMap(s => s.types);
  check('palette loaded: 7 blocks', ours.length > 0 && ours.every(s => s.enabled !== false && !s.err) && types.length === 7, types.join(', ') + (ours.find(s => s.err)?.err ?? ''));

  const deploy = await fetch(`${BASE}/flows`, {method: 'POST', headers: {'Content-Type': 'application/json', 'Node-RED-Deployment-Type': 'full'}, body: JSON.stringify(example)});
  check('example scheme deploys', deploy.ok, `${deploy.status} ${deploy.ok ? '' : await deploy.text()}`);
  const fromApi = await (await fetch(`${BASE}/flows`, {headers: {Accept: 'application/json'}})).json();
  const apiQuest = nodeRedToQuest(fromApi);
  check('admin API export converts without problems', apiQuest.problems.length === 0, JSON.stringify(apiQuest.problems));
  check('…and equals the demo quest', apiQuest.quest && sameAsDemo(apiQuest.quest));

  const browser = await chromium.launch();
  const page = await browser.newPage({viewport: {width: 1500, height: 950}});
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => window.RED?.nodes?.getType?.('qg-task') && RED.nodes.filterNodes({type: 'qg-quest'}).length === 1, null, {timeout: 60000});
  await page.waitForTimeout(1500);
  // First-start dialogs of Node-RED itself (update notifications) — not ours; close if shown.
  const no = page.locator('button', {hasText: /do not enable/i});
  if (await no.count()) { await no.first().click(); await page.waitForTimeout(500); }
  await page.screenshot({path: new URL('workspace.png', OUT).pathname});
  check('editor shows the scheme', true);

  // Every block's edit window: open, look, press Done — twice. Guard for layout changes by the scenario department
  // (owner 2026-11-28): every property has its field in the window (or is kept by the window's code), the texts come
  // from locales (no raw keys), and saving again changes nothing in the export.
  const CODE_KEPT = ['name', 'qgcheck', 'rules', 'outputs', 'hints', 'vars', 'names', 'labels', 'brokerId', 'objectName'];
  const openDone = async (id, shot) => {
    await page.evaluate(x => RED.editor.edit(RED.nodes.node(x)), id);
    await page.waitForSelector('#dialog-form', {state: 'visible', timeout: 15000});
    await page.waitForTimeout(500);
    const info = await page.evaluate(([x, kept]) => {
      const node = RED.nodes.node(x);
      const missing = Object.keys(RED.nodes.getType(node.type).defaults).filter(k => !kept.includes(k) && !$(`#node-input-${k}`).length);
      const text = $('#dialog-form').text();
      return {fields: $('#dialog-form [id^="node-input-"]').length, missing, rawKeys: /\b(common|quest|task|choice|parallel|message|finish|map|check|notify)\.[a-z][a-z-]+/.test(text),
        russian: /[А-Яа-яЁё]{3,}/.test(text)};
    }, [id, CODE_KEPT]);
    if (shot) await page.screenshot({path: new URL(shot, OUT).pathname});
    await page.click('#node-dialog-ok');
    await page.waitForSelector('#dialog-form', {state: 'detached', timeout: 15000}).catch(() => {});
    await page.waitForTimeout(300);
    return info;
  };
  const exportOf = id => page.evaluate(x => JSON.stringify(RED.nodes.convertNode(RED.nodes.node(x))), id);
  for (const n of example.filter(x => x.type.startsWith('qg-'))) {
    const before = errors.length;
    const info = await openDone(n.id, `edit-${n.qid || n.type}.png`);
    const once = await exportOf(n.id);
    await openDone(n.id);
    const twice = await exportOf(n.id);
    check(`edit window ${n.type} ${n.qid || n.area}`, errors.length === before && info.fields > 1 && !info.missing.length && !info.rawKeys && info.russian && once === twice,
      JSON.stringify({fields: info.fields, missing: info.missing, rawKeys: info.rawKeys, russian: info.russian, stable: once === twice, errors: errors.slice(before)}));
  }

  // «Проверить квест»: the example has no points — every task gets the red triangle; the button lists the problems.
  await page.waitForTimeout(1500);
  const invalid = await page.evaluate(() => RED.nodes.filterNodes({type: 'qg-task'}).filter(n => n.valid === false).length);
  check('red triangles: tasks without a point are marked', invalid === 8, `${invalid} of 8`);
  // The tooltip at a triangle: short lines (scenario department 28.11 — it overflowed).
  const tip = await page.evaluate(() => {
    const n = RED.nodes.filterNodes({type: 'qg-task'})[0];
    return {errors: n.validationErrors || [], long: (n.validationErrors || []).some(e => String(e).length > 80)};
  });
  await page.hover('.red-ui-flow-node-error >> nth=0').catch(() => {});
  await page.waitForTimeout(800);
  await page.screenshot({path: new URL('tooltip.png', OUT).pathname});
  check('triangle tooltip: short lines, at most 3 + "ещё N"', tip.errors.length >= 1 && tip.errors.length <= 4 && !tip.long, JSON.stringify(tip));
  const head = example.find(n => n.type === 'qg-quest');
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), head.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.click('#qg-check');
  await page.waitForFunction(() => /ошибок/.test(document.querySelector('#qg-check-out')?.textContent || ''), null, {timeout: 15000}).catch(() => {});
  const listed = await page.evaluate(() => ({text: $('#qg-check-out').text(), items: $('#qg-check-out li').length}));
  await page.screenshot({path: new URL('check-quest.png', OUT).pathname});
  await page.click('#node-dialog-cancel');
  await page.waitForTimeout(300);
  check('«Проверить квест» lists the problems', listed.items === 8 && /ошибок 8/.test(listed.text), JSON.stringify(listed).slice(0, 400));

  // The editor's own export (what Export → Download gives) after opening every window converts unchanged.
  const exportNow = () => page.evaluate(() => RED.nodes.createCompleteNodeSet({credentials: false}));
  let exported = await exportNow();
  writeFileSync(new URL('export-after-edit.json', OUT), JSON.stringify(exported, null, 2));
  let r = nodeRedToQuest(exported);
  check('editor export converts without problems', r.problems.length === 0, JSON.stringify(r.problems));
  check('…equals the demo quest', r.quest && sameAsDemo(r.quest));
  check('…and passes the validator with places from the constructor', r.quest && validateQuest(keepPlaces(r.quest, demo)).ok,
    r.quest ? JSON.stringify(validateQuest(keepPlaces(r.quest, demo)).issues) : '');

  // Add an output to t2 through the dialog: 3 outputs, the old wires stay on outputs 1 and 2.
  const t2 = example.find(n => n.qid === 't2');
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t2.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.click('#dialog-form .red-ui-editableList-addButton >> nth=-1');
  await page.waitForTimeout(300);
  await page.locator('#node-input-rules-container .qg-label').last().fill('новый выход');
  await page.screenshot({path: new URL('edit-t2-added.png', OUT).pathname});
  await page.click('#node-dialog-ok');
  await page.waitForTimeout(500);
  exported = await exportNow();
  const t2n = exported.find(n => n.id === t2.id);
  check('adding an output keeps wires', t2n.outputs === 3 && t2n.wires.length === 3 && t2n.wires[0].length === 1 && t2n.wires[1].length === 1
    && t2n.rules.length === 3 && t2n.rules[2].label === 'новый выход' && t2n.rules[0].when === t2.rules[0].when,
    JSON.stringify({outputs: t2n.outputs, wires: t2n.wires, rules: t2n.rules}));
  r = nodeRedToQuest(exported);
  check('…still converts (an unwired output is harmless)', r.problems.length === 0 && sameAsDemo(r.quest), JSON.stringify(r.problems));

  // A new block from the palette gets the defaults.
  const fresh = await page.evaluate(() => {
    const def = RED.nodes.getType('qg-task');
    return Object.fromEntries(Object.entries(def.defaults).map(([k, v]) => [k, v.value]));
  });
  check('new qg task defaults', fresh.gps === true && fresh.outputs === 1 && fresh.rules.length === 1, JSON.stringify(fresh));

  // «?» help (scenario department 29.11): an icon at every setting; hover ~700 ms → a short tip; click → the block's
  // help in the side panel at that field — the window stays open and keeps what was typed.
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t2.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.fill('#node-input-title', 'typed, not saved');
  const icons = await page.locator('#dialog-form .qg-help').count();
  await page.locator('#dialog-form .qg-help[data-qg-help="playerRadiusM"]').hover();
  await page.waitForTimeout(300);
  const early = await page.locator('.red-ui-popover:visible').count();
  await page.waitForTimeout(900);
  const tipText = (await page.locator('.red-ui-popover:visible').last().innerText().catch(() => '')).trim();
  await page.locator('#dialog-form .qg-help[data-qg-help="playerRadiusM"]').click();
  await page.waitForTimeout(800);
  const helpShown = await page.locator('[data-qg-field="playerRadiusM"]:visible').count();
  const kept = await page.inputValue('#node-input-title');
  check('«?» help: icons at every setting, tip after a pause, click opens the field help, the window keeps its input',
    icons >= 25 && early === 0 && /GPS/.test(tipText) && helpShown === 1 && kept === 'typed, not saved', JSON.stringify({icons, early, tipText, helpShown, kept}));
  await page.click('#node-dialog-cancel');
  await page.waitForTimeout(300);

  // --- the map tab: Broker objects on web-worldmap, a click on a building, «Взять выбранное на карте» in t1 ----------
  const mapPage = await browser.newPage({viewport: {width: 1500, height: 950}});
  mapPage.on('pageerror', e => errors.push(`map: ${e}`));
  await mapPage.goto(`${BASE}/qgmap/`);
  const objectsOk = await mapPage.waitForFunction(() => window.overlays?.['Объекты Broker']?.getLayers().length > 500, null, {timeout: 90000})
    .then(() => true, () => false);
  const count = await mapPage.evaluate(() => window.overlays?.['Объекты Broker']?.getLayers().length ?? 0);
  await mapPage.waitForTimeout(1500);
  await mapPage.screenshot({path: new URL('map-objects.png', OUT).pathname});
  check('map shows the Broker area', objectsOk, `${count} objects`);
  // A named building, clicked the way a person does it (the layer's own click handler sends "clickgeo").
  const picked = await mapPage.evaluate(() => {
    const ls = window.overlays['Объекты Broker'].getLayers();
    const l = ls.find(x => x.feature.properties['вид'] === 'здание' && x.feature.properties['имя']) || ls.find(x => x.feature.properties['вид'] === 'здание');
    window.map.fitBounds(l.getBounds(), {maxZoom: 18});
    l.fire('click', {latlng: l.getBounds().getCenter()});
    return l.feature.properties;
  }).catch(e => ({error: String(e)}));
  await mapPage.waitForTimeout(1500);
  const sel = await (await fetch(`${BASE}/qg-map/selection`)).json();
  check('click on a building is the selection', sel.brokerId === picked.id && Number.isFinite(sel.lat) && sel.radiusM >= 10,
    JSON.stringify({picked, sel}));

  // Regression (scenario department 29.11): ten clicks in a row → only the last object and its label stay selected.
  const clicked = await mapPage.evaluate(async () => {
    const ls = window.overlays['Объекты Broker'].getLayers().filter(x => x.feature.properties['вид'] === 'здание').slice(0, 10);
    for (const l of ls) { l.fire('click', {latlng: l.getBounds().getCenter()}); await new Promise(r => setTimeout(r, 400)); }
    return ls.at(-1).feature.properties.id;
  });
  await mapPage.waitForTimeout(1500);
  // Counted in the page itself: every crosshair marker and every thick red outline that is drawn, wherever it came from.
  const onMap = await mapPage.evaluate(() => ({
    labels: document.querySelectorAll('.leaflet-marker-pane .fa-crosshairs').length,
    outlines: document.querySelectorAll('.leaflet-overlay-pane path[stroke="#d0021b"][stroke-width="4"]').length,
  }));
  const last = await (await fetch(`${BASE}/qg-map/selection`)).json();
  check('ten clicks → only the last selection on the map', onMap.labels === 1 && onMap.outlines === 1 && last.brokerId === clicked, JSON.stringify({onMap, last: last.brokerId, clicked}));
  // back to the first building for the steps below
  await mapPage.evaluate(id => { const l = window.overlays['Объекты Broker'].getLayers().find(x => x.feature.properties.id === id); l.fire('click', {latlng: l.getBounds().getCenter()}); }, picked.id);
  await mapPage.waitForTimeout(1000);
  // Nothing is sent while nobody touches the map (scenario department 29.11: "a message every second").
  const s1 = await (await fetch(`${BASE}/qg-map/stats`)).json();
  await mapPage.waitForTimeout(6000);
  const s2 = await (await fetch(`${BASE}/qg-map/stats`)).json();
  check('qg map is quiet when idle (6 s)', s1.length === 1 && s2[0].sent === s1[0].sent, JSON.stringify({before: s1, after: s2}));

  const t1 = example.find(n => n.qid === 't1');
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t1.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.click('#qg-take');
  await page.waitForTimeout(800);
  const taken = await page.evaluate(() => ({lat: $('#node-input-lat').val(), lon: $('#node-input-lon').val(), r: $('#node-input-radiusM').val(), shown: $('#qg-object').text()}));
  await page.fill('#node-input-playerName', 'Каменный круг');
  await page.screenshot({path: new URL('edit-t1-place.png', OUT).pathname});
  await page.click('#node-dialog-ok');
  await page.waitForTimeout(1500);
  check('«Взять выбранное на карте» fills the task', Number(taken.lat) === sel.lat && Number(taken.lon) === sel.lon && Number(taken.r) === sel.radiusM, JSON.stringify(taken));
  const QL = 'Квест: Демо: Каменный лес';
  const itemsOf = () => mapPage.evaluate(name => Object.keys(window.allData).filter(n => window.allData[n].layer === name), QL);
  const drawn = (await itemsOf()).length;
  await mapPage.screenshot({path: new URL('map-task.png', OUT).pathname});
  check('the task point appears on the quest layer without Deploy', drawn >= 3, `${drawn} shapes`);
  const t1valid = await page.evaluate(id => RED.nodes.node(id).valid !== false, t1.id);
  check('…and its red triangle is gone', t1valid);

  exported = await exportNow();
  r = nodeRedToQuest(exported);
  const place = r.quest?.nodes.find(n => n.id === 't1')?.place;
  check('export carries the place, the Broker id and the player name', r.problems.length === 0 && place?.osm === sel.brokerId
    && place.lat === sel.lat && place.radiusM === sel.radiusM && r.quest.names?.some(n => n.osm === sel.brokerId && n.name === 'Каменный круг'),
    JSON.stringify({problems: r.problems, place: {...place, shape: place?.shape && '…'}, names: r.quest?.names}));
  check('Э2: a building is taken by its contour', place?.kind === 'object' && place.shape?.type === 'area' && place.shape.rings[0].length >= 4,
    JSON.stringify({kind: place?.kind, type: place?.shape?.type, points: place?.shape?.rings?.[0]?.length}));
  // The owner's case (29.11): the task had a circle; now a building is taken → the zone is the contour (no circle
  // radius left over), dashed border drawn — without Deploy. Then «по кругу» → a circle again, no area left over.
  const zoneData = () => mapPage.evaluate(name => { const k = Object.keys(window.allData).find(n => window.allData[n].layer === name && n.endsWith('-zone')); const d = window.allData[k] || {}; return {area: Array.isArray(d.area), radius: d.radius ?? null, dash: d.dashArray ?? null}; }, QL);
  const asContour = await zoneData();
  check('circle → contour without Deploy: area zone, dashed, no radius left', asContour.area && asContour.radius === null && asContour.dash === '6 5', JSON.stringify(asContour));
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t1.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.selectOption('#node-input-zone', 'circle');
  await page.click('#node-dialog-ok');
  await page.waitForTimeout(1500);
  const asCircle = await zoneData();
  check('contour → «по кругу» without Deploy: a circle, no area left', !asCircle.area && Number(asCircle.radius) > 0, JSON.stringify(asCircle));
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t1.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.selectOption('#node-input-zone', 'contour');
  await page.click('#node-dialog-ok');
  await page.waitForTimeout(1500);
  const items = await itemsOf();
  const dashed = await mapPage.evaluate(() => document.querySelectorAll('.leaflet-overlay-pane path[stroke-dasharray="6 5"]').length);
  check('Э2: the contour is drawn — solid outline, dashed GPS border, filled zone',
    ['-zone', '-object', '-pin'].every(k => items.some(n => n.endsWith(k))) && dashed >= 1, JSON.stringify({items, dashed}));

  // Switched-off layers stay off after a redraw (scenario department 29.11).
  await mapPage.evaluate(name => window.map.removeLayer(window.layers[name]), QL); // as the layer menu does it
  await mapPage.waitForTimeout(800);
  await page.evaluate(id => RED.editor.edit(RED.nodes.node(id)), t1.id);
  await page.waitForSelector('#dialog-form', {state: 'visible'});
  await page.fill('#node-input-playerRadiusM', '12');
  await page.click('#node-dialog-ok');
  await page.waitForTimeout(1500);
  const stillOff = await mapPage.evaluate(name => Boolean(window.layers[name]) && !window.map.hasLayer(window.layers[name]), QL);
  check('a switched-off quest layer stays off after a redraw', stillOff);
  // What is really drawn in the page (scenario department 29.11), counted in the DOM — duplicates and orphans included:
  // labels of the task, crosshair markers of the selection, the layer's checkbox state.
  const TITLE = 'Сбор у Каменного леса';
  const mapState = () => mapPage.evaluate(([name, title]) => ({
    taskLabels: [...document.querySelectorAll('.leaflet-tooltip')].filter(e => e.textContent.trim() === title).length,
    selected: document.querySelectorAll('.leaflet-marker-pane .fa-crosshairs').length,
    inMenu: Boolean(window.overlays[name]),
    visible: Boolean(window.layers[name]) && window.map.hasLayer(window.layers[name]),
    checkbox: [...document.querySelectorAll('.leaflet-control-layers-overlays label')].find(l => l.textContent.trim() === name)?.querySelector('input')?.checked ?? null,
  }), [QL, TITLE]);
  let st = await mapState();
  check('a switched-off layer shows nothing of it on the map', st.taskLabels === 0 && st.inMenu && !st.visible && st.checkbox === false, JSON.stringify(st));

  // Deploy again with the map open (the owner's case): the switched-off layer stays off, nothing doubles.
  const flowsNow = await exportNow();
  const re = await fetch(`${BASE}/flows`, {method: 'POST', headers: {'Content-Type': 'application/json', 'Node-RED-Deployment-Type': 'full'}, body: JSON.stringify(flowsNow)});
  await mapPage.waitForTimeout(4000);
  st = await mapState();
  console.log('stats after Deploy:', JSON.stringify(await (await fetch(`${BASE}/qg-map/stats`)).json()));
  // The reconnected tab is asked to reload (web-worldmap wiped its layer menu on reconnect) — nothing drawn twice.
  const asked = await mapPage.evaluate(() => /Схема Node-RED обновлена/.test(document.body.innerText));
  await mapPage.screenshot({path: new URL('map-after-deploy.png', OUT).pathname});
  check('after Deploy the map asks to reload, draws nothing twice', asked && st.taskLabels === 0 && st.selected <= 1, JSON.stringify({asked, ...st}));
  await Promise.all([mapPage.waitForNavigation({timeout: 30000}).catch(() => {}), mapPage.click('a[href^="./?qg="]')]); // the dialog's link
  await mapPage.waitForFunction(() => window.overlays?.['Объекты Broker']?.getLayers().length > 500, null, {timeout: 90000}).catch(() => {});
  await mapPage.waitForTimeout(2000);
  st = await mapState();
  check('after Deploy and reload: the switched-off layer is still off, in the menu, nothing left over', re.ok && st.inMenu && st.taskLabels === 0 && !st.visible && st.checkbox === false && st.selected === 0, JSON.stringify({deploy: re.status, ...st}));
  // A second map tab connects (it gets the full picture); the first tab keeps its switched-off layer.
  const second = await browser.newPage({viewport: {width: 900, height: 700}});
  await second.goto(`${BASE}/qgmap/`);
  await second.waitForFunction(() => window.overlays?.['Объекты Broker']?.getLayers().length > 500, null, {timeout: 90000}).catch(() => {});
  await second.waitForTimeout(1500);
  if (await second.evaluate(() => /Схема Node-RED обновлена/.test(document.body.innerText))) { // opened right after Deploy
    await Promise.all([second.waitForNavigation({timeout: 30000}).catch(() => {}), second.click('a[href^="./?qg="]')]);
    await second.waitForFunction(() => window.overlays?.['Объекты Broker']?.getLayers().length > 500, null, {timeout: 90000}).catch(() => {});
    await second.waitForTimeout(1500);
  }
  const secondHas = await second.evaluate(name => ({inMenu: Boolean(window.overlays[name]), on: Boolean(window.layers[name]) && window.map.hasLayer(window.layers[name])}), QL);
  st = await mapState();
  check('a second map tab: the quest layer is in its menu and off too; the first tab unchanged', secondHas.inMenu && !secondHas.on && !st.visible && st.checkbox === false && st.taskLabels === 0, JSON.stringify({secondHas, ...st}));
  await second.close();
  // Five more selections, then switch the layer on again: only current content, once.
  await mapPage.evaluate(async () => {
    const ls = window.overlays['Объекты Broker'].getLayers().filter(x => x.feature.properties['вид'] === 'здание').slice(10, 15);
    for (const l of ls) { l.fire('click', {latlng: l.getBounds().getCenter()}); await new Promise(r => setTimeout(r, 400)); }
  });
  await mapPage.evaluate(name => window.map.addLayer(window.layers[name]), QL);
  await mapPage.waitForTimeout(1500);
  st = await mapState();
  check('switched on again: current content once, one selection', st.visible && st.checkbox === true && st.taskLabels === 1 && st.selected === 1, JSON.stringify(st));
  await mapPage.waitForTimeout(500);
  await mapPage.screenshot({path: new URL('map-task-margin12.png', OUT).pathname});
  await mapPage.close();

  await page.locator('.red-ui-palette-category', {hasText: 'quest game'}).first().screenshot({path: new URL('palette.png', OUT).pathname}).catch(() => {});
  check('no browser errors', errors.length === 0, errors.join(' | '));
  await browser.close();
} catch (error) {
  check('run', false, error?.stack || error);
}

report.ok = report.checks.every(c => c.pass);
writeFileSync(new URL('report.json', OUT), JSON.stringify(report, null, 2));
console.log(report.ok ? `OK: ${report.checks.length} checks, Node-RED ${report.nodeRed}` : 'FAILED');
process.exit(report.ok ? 0 : 1);

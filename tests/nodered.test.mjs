// Node-RED export → quest v2 (public/quest/nodered.js). The example scheme nodered/examples/demo-stone-forest.json is
// the lab demo quest drawn in Quest Game palette blocks: after import it must equal the engine's demo quest and pass
// the documented lab test file.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const {nodeRedToQuest, keepPlaces, isNodeRedExport} = await import('../public/quest/nodered.js');
const {validateQuest} = await import('../public/quest/format.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {runLab} = await import('../public/engine/runner.js');
const {hasKey} = await import('../public/i18n.js');

const example = () => JSON.parse(readFileSync(new URL('../nodered/examples/demo-stone-forest.json', import.meta.url), 'utf8'));
const demo = demoQuest({west: 11, south: 50.97, east: 11.04, north: 50.99});
const errors = r => r.problems.filter(p => p.level === 'error').map(p => p.code);
const warnings = r => r.problems.filter(p => p.level === 'warning').map(p => p.code);
const edgeKey = e => `${e.from}>${e.to}|${JSON.stringify(e.when ?? null)}|${JSON.stringify(e.do ?? null)}`;

test('the example scheme converts to the engine demo quest', () => {
  const flow = example();
  assert.ok(isNodeRedExport(flow));
  assert.ok(isNodeRedExport({rev: 'x', flows: flow}));
  const r = nodeRedToQuest(flow);
  assert.deepEqual(r.problems, []);
  const q = keepPlaces(r.quest, demo); // places come from the constructor, not from Node-RED
  assert.deepEqual(validateQuest(q).issues, []);
  assert.equal(q.id, demo.id);
  assert.equal(q.start, 't1');
  assert.deepEqual(q.nodes.map(n => n.id).sort(), demo.nodes.map(n => n.id).sort());
  assert.deepEqual(q.edges.map(edgeKey).sort(), demo.edges.map(edgeKey).sort());
  assert.deepEqual(q.vars, demo.vars);
  const t1 = q.nodes.find(n => n.id === 't1');
  assert.deepEqual(t1.hints, demo.nodes.find(n => n.id === 't1').hints);
  assert.deepEqual(t1.points, demo.nodes.find(n => n.id === 't1').points);
  assert.deepEqual(q.nodes.find(n => n.id === 't2').checks, demo.nodes.find(n => n.id === 't2').checks);
  assert.deepEqual(q.nodes.find(n => n.id === 't3').checks, demo.nodes.find(n => n.id === 't3').checks);
  assert.deepEqual(q.nodes.find(n => n.id === 'p1').tasks, ['g1', 'g2', 'g3']);
  assert.equal(q.nodes.find(n => n.id === 'p1').need, 2);
  assert.equal(q.nodes.find(n => n.id === 'egg').hidden, true);
  assert.equal(q.nodes.find(n => n.id === 'r1').reserve, true);

  // The documented lab test file passes on the imported quest exactly as on the built-in one.
  const md = readFileSync(new URL('../docs/LAB_RUN_FORMAT.md', import.meta.url), 'utf8');
  const file = JSON.parse(md.match(/```json\n([\s\S]*?)```/g).map(b => b.slice(8, -3)).find(b => b.includes('quest-game/lab-run')));
  const run = runLab(q, file);
  assert.ok(run.ok, JSON.stringify(run.results.filter(x => !x.pass)));
});

test('problems are named: no quest, two quests, foreign blocks, bad JSON, duplicate ids', () => {
  assert.deepEqual(errors(nodeRedToQuest([{id: 'a', type: 'qg-task', wires: []}])), ['nr.no-quest']);
  const two = example().concat({...example().find(n => n.type === 'qg-quest'), id: 'other'});
  assert.deepEqual(errors(nodeRedToQuest(two)), ['nr.many-quests']);

  const flow = example();
  const z = flow[0].id;
  flow.push({id: 'fn1', type: 'function', z, name: 'мой код', wires: [[]]});
  flow.find(n => n.qid === 't2').rules[0].when = '{answer: right}';
  flow.find(n => n.qid === 'g2').qid = 'g1';
  const r = nodeRedToQuest(flow);
  assert.deepEqual(errors(r).sort(), ['nr.duplicate-id', 'nr.foreign-node', 'nr.json']);
  assert.equal(r.problems.find(p => p.code === 'nr.foreign-node').node, 'мой код');
  assert.equal(r.problems.find(p => p.code === 'nr.json').params.n, 1);
});

test('warnings: an "else" output above a condition, wires out of a parallel task, disabled blocks', () => {
  const flow = example();
  const t2 = flow.find(n => n.qid === 't2');
  t2.rules.reverse(); // plain exit first → the condition below it is never reached
  const g1 = flow.find(n => n.qid === 'g1');
  g1.rules = [{label: '', when: '', do: ''}];
  g1.wires = [[flow.find(n => n.qid === 'endBad').id]];
  flow.find(n => n.qid === 'r1').d = true;
  const r = nodeRedToQuest(flow);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(warnings(r).sort(), ['nr.after-plain', 'nr.disabled', 'nr.parallel-task-wire']);
  assert.ok(!r.quest.edges.some(e => e.from === 'g1'));
  assert.ok(!r.quest.nodes.some(n => n.id === 'r1'));
});

test('ids: empty block ids are derived from Node-RED ids; the quest id must be lowercase', () => {
  const flow = example();
  const m1 = flow.find(n => n.qid === 'm1');
  m1.qid = '';
  flow.find(n => n.type === 'qg-quest').qid = 'Demo';
  const r = nodeRedToQuest(flow);
  assert.deepEqual(errors(r), ['nr.quest-id']);
  const id = r.quest.nodes.find(n => n.type === 'message').id;
  assert.match(id, /^n[A-Za-z0-9]{1,12}$/);
  assert.ok(r.quest.edges.some(e => e.to === id) && r.quest.edges.some(e => e.from === id));
});

test('junction loops do not hang; other tabs are ignored', () => {
  const flow = example();
  const z = flow[0].id;
  flow.push({id: 'tab2', type: 'tab', label: 'черновик'}, {id: 'x1', type: 'function', z: 'tab2', wires: []});
  flow.push({id: 'ja', type: 'junction', z, wires: [['jb']]}, {id: 'jb', type: 'junction', z, wires: [['ja']]});
  flow.find(n => n.qid === 'endBad').wires = [];
  const m1 = flow.find(n => n.qid === 'm1');
  m1.wires[1].push('ja');
  const r = nodeRedToQuest(flow);
  assert.deepEqual(r.problems, []);
});

test('re-import keeps places and participants set in the constructor', () => {
  const r = nodeRedToQuest(example());
  const old = {...demo, participants: [{code: 'ABCDEF'}]};
  const q = keepPlaces(r.quest, old);
  assert.deepEqual(q.nodes.find(n => n.id === 'g3').place, demo.nodes.find(n => n.id === 'g3').place);
  assert.deepEqual(q.participants, [{code: 'ABCDEF'}]);
  assert.equal(keepPlaces(r.quest, null), r.quest);
});

test('every importer problem has a Russian text', () => {
  const src = readFileSync(new URL('../public/quest/nodered.js', import.meta.url), 'utf8');
  const codes = [...new Set([...src.matchAll(/(?:err|warn)\('(nr\.[a-z-]+)'/g)].map(m => m[1]))];
  assert.ok(codes.length >= 12);
  for (const c of codes) assert.ok(hasKey(`issue.${c}`), c);
});

test('the downloadable palette matches the package version, the example is the same scheme', async () => {
  const {PALETTE_FILE, PALETTE_VERSION, EXAMPLE_FILE} = await import('../public/quest/nodered.js');
  const pkg = JSON.parse(readFileSync(new URL('../nodered/node-red-contrib-quest-game/package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, PALETTE_VERSION);
  assert.ok(readFileSync(new URL(`../public${PALETTE_FILE}`, import.meta.url)).length > 1000);
  assert.deepEqual(JSON.parse(readFileSync(new URL(`../public${EXAMPLE_FILE}`, import.meta.url), 'utf8')), example());
});

// --- palette v0.2.0: places, names and labels drawn on the qg map tab -------------------------------------------------
const qgmap = await import('../nodered/node-red-contrib-quest-game/lib/qgmap.js');
const qgmapDeps = await import('../public/map/osm.js');
const F_validate = q => validateQuest(q).issues;
const {SHARED} = await import('../nodered/build.mjs');
const {placeChanges} = await import('../public/quest/nodered.js');

// Owner 2026-11-30: «на Node-RED не отвлекаемся» — the palette is frozen at 0.4.23; the site's modules move on without it.
test('the palette carries exact copies of the map modules of Quest Game', {skip: 'palette frozen at 0.4.23 (owner 2026-11-30)'}, () => {
  for (const f of SHARED) {
    assert.equal(readFileSync(new URL(`../nodered/node-red-contrib-quest-game/lib/${f}`, import.meta.url), 'utf8'),
      readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'), `${f} differs — run node nodered/build.mjs`);
  }
});

test('qg map: objects become features; a click gives a centre, a covering radius and the Broker id', () => {
  const {buildObjects} = qgmapDeps;
  const area = {elements: [
    {type: 'way', id: 1, tags: {building: 'yes', name: 'Хранилище'}, geometry: [{lat: 0, lon: 0}, {lat: 0, lon: 0.001}, {lat: 0.0005, lon: 0.001}, {lat: 0.0005, lon: 0}, {lat: 0, lon: 0}]},
    {type: 'way', id: 2, tags: {highway: 'residential'}, geometry: [{lat: 0, lon: 0}, {lat: 0.001, lon: 0}, {lat: 0.002, lon: 0}]},
    {type: 'node', id: 3, lat: 0.001, lon: 0.001, tags: {natural: 'tree'}},
  ]};
  const fc = qgmap.featuresOf(buildObjects(area).objects);
  assert.deepEqual(fc.features.map(f => f.geometry.type).sort(), ['LineString', 'Point', 'Polygon']);
  const house = fc.features.find(f => f.properties.id === 'way/1');
  assert.equal(house.properties['имя'], 'Хранилище');
  assert.equal(house.properties['вид'], 'здание');
  assert.ok(house.properties['тип']);
  const s = qgmap.selectionFromClick({action: 'clickgeo', name: qgmap.LAYERS.objects, ...house});
  assert.equal(s.brokerId, 'way/1');
  assert.ok(Math.abs(s.lat - 0.00025) < 1e-6 && Math.abs(s.lon - 0.0005) < 1e-6);
  assert.ok(s.radiusM >= 60 && s.radiusM <= 70, s.radiusM); // half-diagonal ~62 m → covered
  assert.equal(qgmap.selectionFromClick(fc.features.find(f => f.properties.id === 'way/2')).radiusM, 15);
  assert.equal(qgmap.selectionFromPoint({lat: '50.1', lon: '11.2'}).kind, 'point');
  assert.equal(qgmap.selectionFromPoint({}), null);
  const v = qgmap.viewOf({south: 50, west: 11, north: 50.009, east: 11.014}); // ~1 km: street zoom, centre of the box
  assert.deepEqual([v.lat, v.lon, v.zoom], [50.0045, 11.007, 16]);
  assert.equal(qgmap.viewOf(null), null);
  const style = new Function(`return ${qgmap.styleSource()}`)(); // as web-worldmap revives it
  assert.equal(style(house).color, '#8f7c64');
  // Click handler without a popup (web-worldmap 5.9.2 popup bug): sends clickgeo through the page's websocket.
  const sent = [];
  const each = new Function('ws', `return ${qgmap.eachFeatureSource()}`)({send: x => sent.push(JSON.parse(x))});
  const handlers = {};
  let tip = '';
  each(house, {bindTooltip: t => { tip = t; }, on: (ev, fn) => { handlers[ev] = fn; }, bindPopup: () => assert.fail('no popups')});
  handlers.click();
  assert.equal(tip, `Хранилище — ${house.properties['тип']}`);
  assert.equal(sent[0].action, 'clickgeo');
  assert.equal(qgmap.selectionFromClick(sent[0]).brokerId, 'way/1');
});

test('qg map: one layer per quest — zones with the GPS margin, player names and labels; old layers are cleared', () => {
  const plan = qgmap.planFrom([
    {type: 'qg-quest', z: 'tabA', title: 'Каменный лес', names: [{brokerId: 'way/9', name: 'Дева', lat: 50.1, lon: 11.1}], labels: [{text: 'вход', lat: 50.2, lon: 11.2}]},
    {type: 'qg-task', z: 'tabA', id: 'a', title: 'Сбор', lat: '50', lon: '11', radiusM: '25', playerRadiusM: '10', playerName: 'Хранилище'},
    {type: 'qg-task', z: 'tabA', id: 'b', title: 'без точки', lat: '', lon: ''},
    {type: 'qg-quest', z: 'tabB', title: 'GPS Тест №1'},
    {type: 'qg-task', z: 'tabB', id: 'c', title: 'Точка', lat: '50.3', lon: '11.3'},
    {type: 'qg-quest', z: 'tabC', title: 'Пустой'},
    {type: 'qg-quest', z: 'tabD', title: 'GPS Тест №1'},
    {type: 'qg-task', z: 'tabD', id: 'd', title: 'Ещё', lat: '50.4', lon: '11.4'},
  ]);
  assert.deepEqual(plan.quests.map(q => q.layer), ['Квест: Каменный лес', 'Квест: GPS Тест №1', 'Квест: GPS Тест №1 (2)']);
  const a = plan.quests[0];
  assert.equal(a.tasks.length, 1);
  assert.deepEqual(a.names.map(n => n.name), ['Дева', 'Хранилище']);
  // Items replaced by name inside stable layers; gone items deleted by name; layers of gone quests cleared.
  const first = qgmap.planMessages(plan, {});
  assert.deepEqual(Object.keys(first.drawn), ['Квест: Каменный лес', 'Квест: GPS Тест №1', 'Квест: GPS Тест №1 (2)']);
  const items = first.messages[0].payload;
  assert.ok(items.every(x => x.layer === 'Квест: Каменный лес'));
  assert.equal(items.find(x => x.name.endsWith('-0-zone')).radius, 25);
  assert.equal(items.find(x => x.name.endsWith('-0-object')).radius, 35);
  assert.equal(items.find(x => x.name.endsWith('-0-object')).dashArray, '6 5');
  assert.equal(items.find(x => x.name.endsWith('-0-pin')).label, 'Сбор');
  assert.ok(items.some(x => x.label === 'вход') && items.some(x => x.label === 'Дева'));
  const names = first.messages.flatMap(m => m.payload).map(x => x.name);
  assert.equal(new Set(names).size, names.length); // worldmap keys items by name
  // next redraw: the quest "GPS Тест №1 (2)" is gone, "Каменный лес" lost its label
  const second = qgmap.planMessages({quests: [{...plan.quests[0], labels: []}, plan.quests[1]]}, first.drawn);
  const flat = second.messages.flatMap(m => (Array.isArray(m.payload) ? m.payload : [m.payload]));
  assert.ok(flat.some(x => x.deleted && x.name.includes('-label-0')));
  // every item drawn before is deleted first (web-worldmap merges a re-sent item with its old properties)
  const kept = second.messages[0].payload;
  const firstItem = kept.findIndex(x => !x.deleted);
  assert.ok(kept.slice(0, firstItem).some(x => x.name.endsWith('-0-zone')) && kept.slice(firstItem).some(x => x.name.endsWith('-0-zone') && !x.deleted));
  assert.ok(flat.some(x => x.deleted && first.drawn['Квест: GPS Тест №1 (2)'].includes(x.name)));
  assert.deepEqual(second.messages.at(-1).payload.command.clearlayer, ['Квест: GPS Тест №1 (2)']);
  assert.ok(!flat.some(x => x.command?.map?.delete || x.command?.hidelayer)); // never deletes or hides layers that stay
  assert.deepEqual(qgmap.planMessages({quests: []}, {}).messages, []);
  // «Выбрано»: two named items, replaced each time
  const selA = qgmap.selectedItems({geometry: {type: 'Polygon', coordinates: [[[11, 50], [11.001, 50], [11.001, 50.001], [11, 50]]]}}, {lat: 50, lon: 11, name: 'A'});
  assert.deepEqual(selA.map(x => [x.name, Boolean(x.deleted)]), [['qg-selected-outline', true], ['qg-selected-label', true], ['qg-selected-outline', false], ['qg-selected-label', false]]);
  const selB = qgmap.selectedItems(null, {lat: 50, lon: 11});
  assert.ok(!selB.some(x => x.name === 'qg-selected-outline' && !x.deleted)); // a spot has no outline: the old one goes
});

test('importer: a point picked in Node-RED becomes the task place; names and labels go to the quest', () => {
  const flow = example();
  const t1 = flow.find(n => n.qid === 't1');
  Object.assign(t1, {lat: '50.98', lon: '11.03', radiusM: '25', playerRadiusM: '', exitBufferPct: '20', brokerId: 'way/77', playerName: 'Каменный круг'});
  const head = flow.find(n => n.type === 'qg-quest');
  head.names = [{brokerId: 'way/5', name: 'Дева', osmName: 'Jugendhaus', lat: 1, lon: 2}];
  head.labels = [{text: 'вход во двор', lat: '50.981', lon: '11.031'}, {text: '', lat: 1, lon: 1}];
  const r = nodeRedToQuest(flow);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.quest.nodes.find(n => n.id === 't1').place,
    {kind: 'circle', lat: 50.98, lon: 11.03, radiusM: 25, playerRadiusM: 30, exitBufferPct: 20, osm: 'way/77'});
  assert.deepEqual(r.quest.names, [{osm: 'way/77', name: 'Каменный круг'}, {osm: 'way/5', name: 'Дева'}]);
  assert.deepEqual(r.quest.labels, [{lat: 50.981, lon: 11.031, text: 'вход во двор'}]);

  // The scheme's point wins over the saved one; tasks without a point keep theirs; moves are listed.
  const q = keepPlaces(r.quest, demo);
  assert.equal(q.nodes.find(n => n.id === 't1').place.osm, 'way/77');
  assert.deepEqual(q.nodes.find(n => n.id === 'g1').place, demo.nodes.find(n => n.id === 'g1').place);
  const moves = placeChanges(q, demo);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].id, 't1');
  assert.ok(moves[0].m > 100);
  assert.deepEqual(F_validate(q).filter(i => i.level === 'error'), []);

  t1.lon = '';
  assert.deepEqual(errors(nodeRedToQuest(flow)), ['nr.place']);
  Object.assign(t1, {lon: '11', radiusM: '5000'});
  assert.deepEqual(errors(nodeRedToQuest(flow)), ['nr.radius']);
});

test('validator: names and labels must be well-formed', () => {
  const q = keepPlaces(nodeRedToQuest(example()).quest, demo);
  assert.deepEqual(F_validate({...q, names: [{osm: 'way/1', name: 'Дева'}], labels: [{lat: 1, lon: 2, text: 'вход'}]}), []);
  assert.ok(F_validate({...q, names: [{osm: 'house', name: 'x'}]}).some(i => i.code === 'quest.names'));
  assert.ok(F_validate({...q, labels: [{lat: 200, lon: 2, text: 'x'}]}).some(i => i.code === 'quest.labels'));
});

test('«Проверить квест» in Node-RED: one result per quest tab, every error tied to its block', async () => {
  const {checkScheme, errorsByBlock} = await import('../nodered/node-red-contrib-quest-game/lib/qgcheck.js');
  const flow = example();
  let r = checkScheme(flow);
  assert.equal(r.quests.length, 1);
  const q = r.quests[0];
  assert.equal(q.title, 'Демо: Каменный лес');
  assert.equal(q.errors, 8); // the example has no points: one error per task
  const marked = errorsByBlock(r);
  const t1 = flow.find(n => n.qid === 't1');
  assert.match(marked[t1.id][0], /Точка задания не поставлена/);
  assert.ok(q.problems.every(p => p.nrId && p.text && !p.text.includes('issue.')));

  // With points everywhere: no errors; a second quest on another tab is checked on its own; a foreign block is named.
  for (const n of flow) if (n.type === 'qg-task') Object.assign(n, {lat: '50.5', lon: '11.5'});
  const tab2 = 'tab-second';
  flow.push({id: tab2, type: 'tab', label: 'Второй'},
    {id: 'q2', type: 'qg-quest', z: tab2, qid: 'second', title: 'Второй', wires: [['fin2']]},
    {id: 'fin2', type: 'qg-finish', z: tab2, qid: 'end', text: 'Конец', wires: []},
    {id: 'fn2', type: 'function', z: tab2, name: 'мой код', wires: [[]]});
  r = checkScheme(flow);
  assert.deepEqual(r.quests.map(x => [x.title, x.ok]), [['Демо: Каменный лес', true], ['Второй', false]]);
  assert.ok(errorsByBlock(r).fn2[0].includes('function'));
  assert.deepEqual(checkScheme([]).quests, []);
});

test('palette texts: every key the windows use is in locales/ru (the scenario department file); en-US is its copy', () => {
  const base = new URL('../nodered/node-red-contrib-quest-game/', import.meta.url);
  const html = readFileSync(new URL('quest-game.html', base), 'utf8');
  const ru = JSON.parse(readFileSync(new URL('locales/ru/quest-game.json', base), 'utf8'));
  const has = key => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), ru) !== undefined;
  const used = new Set([
    ...[...html.matchAll(/data-i18n="(?:\[placeholder\])?node-red-contrib-quest-game\/quest-game:([\w.-]+)"/g)].map(m => m[1]),
    ...[...html.matchAll(/\bT\('([\w.-]+)'/g)].map(m => m[1]),
    ...[...html.matchAll(/T\(i === 0 \? '([\w.-]+)' : '([\w.-]+)'\)/g)].flatMap(m => [m[1], m[2]]),
    ...[...html.matchAll(/'(task\.place-(?:point|none))'/g)].map(m => m[1]),
  ]);
  assert.ok(used.size > 80, used.size);
  for (const k of used) assert.ok(has(k), `locales/ru/quest-game.json has no "${k}"`);
  // No Russian words left in the logic file (they belong to the scenario department's files).
  const code = html.replace(/\/\/[^\n]*/g, '').replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/[А-Яа-яЁё]{3,}/.test(code), code.match(/.{0,40}[А-Яа-яЁё]{3,}.{0,20}/)?.[0]);
  for (const f of ['quest-game.json', 'quest-game.html']) {
    assert.equal(readFileSync(new URL(`locales/en-US/${f}`, base), 'utf8'), readFileSync(new URL(`locales/ru/${f}`, base), 'utf8'));
  }
  const help = readFileSync(new URL('locales/ru/quest-game.html', base), 'utf8');
  for (const t of ['qg-quest', 'qg-task', 'qg-choice', 'qg-parallel', 'qg-message', 'qg-finish', 'qg-map']) assert.ok(help.includes(`data-help-name="${t}"`), t);
});

test('Э2 contour: a clicked object carries its form; the task counts by contour unless "по кругу"; the map draws the zone', async () => {
  const M = 1 / 111195;
  const ring = [[11, 50], [11 + 100 * M, 50], [11 + 100 * M, 50 + 50 * M], [11, 50 + 50 * M], [11, 50]]; // GeoJSON [lon, lat]
  const s = qgmap.selectionFromClick({properties: {id: 'way/5', 'имя': 'Дом'}, geometry: {type: 'Polygon', coordinates: [ring]}});
  assert.equal(s.shape.type, 'area');
  assert.deepEqual(s.shape.rings[0][0], [50, 11]);
  assert.equal(qgmap.selectionFromClick({properties: {id: 'node/1'}, geometry: {type: 'Point', coordinates: [11, 50]}}).shape, null);
  const street = qgmap.selectionFromClick({properties: {id: 'way/6'}, geometry: {type: 'LineString', coordinates: [[11, 50], [11.001, 50]]}});
  assert.equal(street.shape.type, 'line');

  const flow = example();
  const t1 = flow.find(n => n.qid === 't1');
  Object.assign(t1, {lat: String(s.lat), lon: String(s.lon), radiusM: '45', playerRadiusM: '8', brokerId: 'way/5', shape: JSON.stringify(s.shape), zone: 'contour'});
  let q = nodeRedToQuest(flow).quest.nodes.find(n => n.id === 't1');
  assert.equal(q.place.kind, 'object');
  assert.deepEqual(q.place.shape, s.shape);
  assert.equal(q.place.osm, 'way/5');
  t1.zone = 'circle';
  q = nodeRedToQuest(flow).quest.nodes.find(n => n.id === 't1');
  assert.equal(q.place.kind, 'circle');
  assert.equal(q.place.shape, undefined);
  Object.assign(t1, {zone: 'contour', shape: '{"broken'});
  assert.deepEqual(errors(nodeRedToQuest(flow)), ['nr.shape']);

  const plan = qgmap.planFrom([{type: 'qg-quest', z: 'A', title: 'К'},
    {type: 'qg-task', z: 'A', id: 'x', title: 'Дом', lat: s.lat, lon: s.lon, playerRadiusM: '8', zone: 'contour', shape: JSON.stringify(s.shape)},
    {type: 'qg-task', z: 'A', id: 'y', title: 'Круг', lat: s.lat, lon: s.lon, zone: 'circle', shape: JSON.stringify(s.shape)}]);
  const its = qgmap.planMessages(plan, {}).messages[0].payload;
  const zone = its.find(x => x.name.endsWith('-0-zone'));
  assert.ok(Array.isArray(zone.area) && zone.area.length >= 1 && zone.dashArray === '6 5' && zone.fillOpacity > 0); // dashed border + fill
  assert.ok(Array.isArray(its.find(x => x.name.endsWith('-0-object')).line)); // the object's solid outline
  assert.equal(its.find(x => x.name.endsWith('-1-zone')).radius, 30); // "по кругу" stays a circle
});

test('choice: the output labels are the buttons the player sees (scenario department 29.11: buttons showed f1/f2)', async () => {
  const {viewOf, newGame, apply, optionTitle} = await import('../public/engine/game.js');
  const flow = [
    {id: 'q', type: 'qg-quest', z: 'tab', questId: 'logic-test-01', title: 'Риск или победа', wires: [['c']]},
    {id: 'c', type: 'qg-choice', z: 'tab', stepId: 'c1', title: 'Выбор пути', text: 'Куда?', rules: [{label: 'вариант 1', do: ''}, {label: 'вариант 2', do: ''}], wires: [['f1'], ['f2']]},
    {id: 'f1', type: 'qg-finish', z: 'tab', stepId: 'f1', text: 'Победа'},
    {id: 'f2', type: 'qg-finish', z: 'tab', stepId: 'f2', text: 'Риск'},
  ];
  const r = nodeRedToQuest(flow);
  const c1 = r.quest.nodes.find(n => n.type === 'choice');
  assert.deepEqual(c1.optionTitles, {[c1.options[0]]: 'вариант 1', [c1.options[1]]: 'вариант 2'});
  const st = apply(r.quest, newGame(r.quest, 'p1'), {type: 'start', at: 1}).state;
  assert.deepEqual(viewOf(r.quest, st).items[0].options.map(o => o.title), ['вариант 1', 'вариант 2']);
  assert.equal(optionTitle(r.quest, {options: ['x']}, 'x'), 'x');
  assert.ok(validateQuest({...r.quest, nodes: r.quest.nodes.map(n => n.type === 'choice' ? {...n, optionTitles: {nope: 'x'}} : n)}).issues.some(i => i.code === 'choice.option-titles'));
});

test('«?» help: every setting of every window has a short tip and a section in the block help (scenario department 29.11)', () => {
  const base = new URL('../nodered/node-red-contrib-quest-game/', import.meta.url);
  const html = readFileSync(new URL('quest-game.html', base), 'utf8');
  const ru = JSON.parse(readFileSync(new URL('locales/ru/quest-game.json', base), 'utf8'));
  const help = readFileSync(new URL('locales/ru/quest-game.html', base), 'utf8');
  const alias = {lat: 'point', lon: 'point', 'rules-container': 'rules', 'hints-container': 'hints', 'vars-container': 'vars', 'names-container': 'names', 'labels-container': 'labels'};
  let total = 0;
  for (const m of html.matchAll(/<script type="text\/html" data-template-name="([\w-]+)">([\s\S]*?)<\/script>/g)) {
    const [, type, body] = m;
    const fields = new Set([...body.matchAll(/<(?:input|select|textarea|ol)\b([^>]*)>/g)]
      .filter(x => !/type="hidden"/.test(x[1]))
      .map(x => x[1].match(/id="node-input-([\w-]+)"/)?.[1]).filter(Boolean)
      .filter(id => id !== 'name' || type === 'qg-map')
      .map(id => alias[id] || id));
    const section = help.slice(help.indexOf(`data-help-name="${type}"`), help.indexOf('</script>', help.indexOf(`data-help-name="${type}"`)));
    for (const f of fields) {
      total++;
      assert.ok(ru.help?.[type]?.[f] || ru.help?.common?.[f], `no tip help.${type}.${f}`);
      assert.ok(section.includes(`data-qg-field="${f}"`), `no help section for ${type} ${f}`);
    }
  }
  assert.ok(total >= 45, total);
});

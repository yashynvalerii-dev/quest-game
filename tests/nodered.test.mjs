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

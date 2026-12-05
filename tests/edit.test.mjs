// Quest editing model of the constructor (public/quest/edit.js). Coordinates are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const E = await import('../public/quest/edit.js');
const {validateQuest} = await import('../public/quest/format.js');

function filled(q, id, title) {
  return E.updateTask(q, id, {title, text: `Идите к точке «${title}».`});
}

// A world with one activity «a1» and its finish — the usual start of the tests below.
const world = () => E.addFinish(E.addActivity(E.createQuest('Прогулка', 'q-test'), 'Прогулка').quest, 'a1');

test('Free Play stage 2: tasks go into an activity, before its finish, linked in order; the activity starts at t1', () => {
  let q = world();
  assert.deepEqual(q.nodes.map(n => [n.id, n.type, n.activity]), [['end1', 'finish', 'a1']]);
  assert.equal(q.activities[0].start, 'end1');
  let r = E.addTask(q, {lat: 50.1, lon: 11}, 'a1'); q = r.quest;
  assert.equal(r.id, 't1');
  r = E.addTask(q, {lat: 50.101, lon: 11.002}, 'a1'); q = r.quest;
  assert.equal(r.id, 't2');
  assert.deepEqual(q.nodes.map(n => n.id), ['t1', 't2', 'end1']);
  assert.equal(q.activities[0].start, 't1');
  assert.equal(q.start, undefined);
  assert.deepEqual(q.edges, [{from: 't1', to: 't2'}, {from: 't2', to: 'end1'}]);
  assert.throws(() => E.addTask(q, {}, 'nope'), RangeError);
});

test('a constructor-built quest passes the validator once texts are written', () => {
  let q = world();
  q = E.addTask(q, {lat: 50.1, lon: 11}, 'a1').quest;
  q = E.addTask(q, {lat: 50.101, lon: 11.002}, 'a1').quest;
  const before = validateQuest(q);
  assert.equal(before.ok, false);
  assert.ok(before.issues.some(i => i.code === 'task.title' && i.node === 't1'));
  q = filled(filled(q, 't1', 'Фонтан'), 't2', 'Дуб');
  q = E.setSettings(q, {contact: 'Telegram @org'});
  assert.deepEqual(validateQuest(q), {ok: true, issues: []});
  assert.equal(q.formatVersion, 2);
});

test('move and remove keep the chain correct; ids are reused only when free', () => {
  let q = world();
  for (let i = 0; i < 3; i += 1) q = E.addTask(q, {lat: 50, lon: 11}, 'a1').quest;
  q = E.moveTask(q, 't3', -1);
  assert.deepEqual(E.tasksOf(q).map(t => t.id), ['t1', 't3', 't2']);
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t3', 't3>t2', 't2>end1']);
  assert.deepEqual(E.tasksOf(E.moveTask(q, 't1', -1)).map(t => t.id), ['t1', 't3', 't2']); // edge: no move
  q = E.removeTask(q, 't3');
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t2', 't2>end1']);
  assert.equal(E.addTask(q, {}, 'a1').id, 't3');
  q = E.removeTask(E.removeTask(q, 't1'), 't2');
  assert.equal(q.activities[0].start, 'end1');
  assert.deepEqual(q.edges, []);
});

test('updateTask merges nested parts and never touches the input', () => {
  const q0 = E.addTask(world(), {lat: 50, lon: 11}, 'a1').quest;
  const q1 = E.setCheck(E.updateTask(q0, 't1', {place: {radiusM: 15}}), 't1', 'gps', {confirm: 'Я тут'});
  const t = E.tasksOf(q1)[0];
  assert.equal(t.place.radiusM, 15);
  assert.equal(t.place.playerRadiusM, 30);
  assert.equal(t.place.lat, 50);
  assert.deepEqual(t.checks, {need: 'all', list: [{kind: 'gps', confirm: 'Я тут'}]});
  assert.equal(E.tasksOf(q0)[0].place.radiusM, 30);
  assert.equal(t.revision, 1); // draft: no revision count
});

test('edits of a switched-on quest raise the task revision (live edits)', () => {
  let q = E.addTask(world(), {lat: 50, lon: 11}, 'a1').quest;
  q = {...q, status: 'active'};
  q = E.updateTask(q, 't1', {text: 'Новый текст'});
  q = E.updateTask(q, 't1', {place: {lat: 50.0001}});
  assert.equal(E.tasksOf(q)[0].revision, 3);
});

test('checks, hints, eggs and reserve tasks: the line skips eggs and reserve tasks', () => {
  let q = world();
  for (let i = 0; i < 3; i += 1) q = E.addTask(q, {lat: 50, lon: 11}, 'a1').quest;
  q = E.setCheck(q, 't1', 'code', {value: 'Eiche 7'});
  q = E.setCheck(q, 't1', 'answer', {values: ['7', 'семь']});
  q = E.updateTask(q, 't1', {checks: {need: 'any'}});
  assert.deepEqual(E.tasksOf(q)[0].checks.list.map(c => c.kind), ['gps', 'code', 'answer']);
  assert.equal(E.tasksOf(q)[0].checks.list[2].attempts, 3);
  q = E.setCheck(q, 't1', 'gps', null);
  assert.equal(E.tasksOf(q)[0].checks.need, 'any');
  q = E.setHints(q, 't1', [{text: 'a', when: {idle: '5m'}}, {text: 'b', cost: 5}]);
  assert.equal(E.tasksOf(q)[0].hints.length, 2);
  q = E.setHints(q, 't1', []);
  assert.equal(E.tasksOf(q)[0].hints, undefined);
  q = E.updateTask(q, 't2', {hidden: true});
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t3', 't3>end1']);
  q = E.updateTask(q, 't2', {hidden: undefined, reserve: true});
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t3', 't3>end1']);
  q = E.updateTask(q, 't2', {reserve: undefined});
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t2', 't2>t3', 't3>end1']);
  assert.match(E.newQrValue(), /^QG-[A-Z0-9]{6}$/);
  assert.equal(E.setSettings(q, {scoring: 'timed'}).settings.scoring, 'timed');
});

test('coordinates as people paste them', () => {
  const ok = [
    ['50.97, 11.02', {lat: 50.97, lon: 11.02}],
    ['50,97 11,02', {lat: 50.97, lon: 11.02}],
    ['50.97 11.02', {lat: 50.97, lon: 11.02}],
    ['50.97;11.02', {lat: 50.97, lon: 11.02}],
    ['-33.8688, 151.2093', {lat: -33.8688, lon: 151.2093}],
    ['https://www.google.com/maps/place/X/@50.9,11.0,17z/data=!3d50.9712345!4d11.0298765', {lat: 50.971235, lon: 11.029877}],
    ['https://www.google.com/maps/@50.9712,11.0298,15z', {lat: 50.9712, lon: 11.0298}],
  ];
  for (const [text, want] of ok) assert.deepEqual(E.parseCoordinates(text), want, text);
  for (const bad of ['', 'Erfurt', '51,01,11,00', '91, 10', '50, 181', '50.1']) assert.equal(E.parseCoordinates(bad), null, bad);
});

test('random quest ids fit the rules pattern', () => {
  for (let i = 0; i < 50; i += 1) assert.match(E.randomId('q-'), /^q-[a-z0-9]{10}$/);
});

test('deleting a quest: asks with the title, refuses a switched-on quest, reports a failure', async () => {
  const {removeQuest, canDelete} = await import('../public/quest/remove.js');
  const gone = [];
  const cloud = {deleteQuest: async id => { gone.push(id); }};
  const said = [];
  const io = answer => ({ask: msg => { said.push(msg); return answer; }, tell: msg => said.push(msg)});
  assert.equal(await removeQuest(cloud, {id: 'q1', title: 'GPS Тест', status: 'draft'}, io(true)), true);
  assert.match(said.at(-1), /GPS Тест/);
  assert.equal(await removeQuest(cloud, {id: 'q2', title: 'x', status: 'draft'}, io(false)), false);
  assert.equal(await removeQuest(cloud, {id: 'q3', title: 'x', status: 'active'}, io(true)), false);
  assert.equal(canDelete({status: 'active'}), false);
  assert.deepEqual(gone, ['q1']);
  const broken = {deleteQuest: async () => { throw Object.assign(new Error('x'), {code: 'permission-denied'}); }};
  assert.equal(await removeQuest(broken, {id: 'q4', status: 'draft'}, io(true)), false);
  assert.match(said.at(-1), /permission-denied/);
});

test('Free Play: a new quest is an empty world; an activity line without a finish links its tasks; the finish comes and goes', () => {
  let q = E.createQuest('Мир', 'q-w');
  assert.deepEqual([q.nodes, q.edges, q.start, q.activities], [[], [], undefined, undefined]);
  q = E.addActivity(q, 'Квест').quest;
  assert.deepEqual(q.activities, [{id: 'a1', title: 'Квест', launch: 'auto'}]);
  q = E.addTask(q, {lat: 50, lon: 11}, 'a1').quest;
  q = E.addTask(q, {lat: 50.001, lon: 11}, 'a1').quest;
  assert.equal(q.activities[0].start, 't1');
  assert.deepEqual(q.edges, [{from: 't1', to: 't2'}]);
  q = E.addFinish(q, 'a1');
  assert.deepEqual(q.edges, [{from: 't1', to: 't2'}, {from: 't2', to: 'end1'}]);
  q = E.updateFinish(q, 'a1', {result: 'failed', text: 'Не успели'});
  assert.deepEqual([E.finishOf(q, 'a1').result, E.finishOf(q, 'a1').text], ['failed', 'Не успели']);
  q = E.removeFinish(E.removeTask(E.removeTask(q, 't1'), 't2'), 'a1');
  assert.deepEqual([q.nodes, q.edges, q.activities[0].start], [[], [], undefined]);
});

test('Free Play stage 2: two activities keep their own lines; a task moves between them; removing an activity removes its steps', () => {
  let q = world();
  q = E.addActivity(q, 'Соревнование').quest;
  assert.equal(q.activities[1].id, 'a2');
  for (const act of ['a1', 'a2', 'a1', 'a2']) q = E.addTask(q, {lat: 50, lon: 11}, act).quest;
  q = E.addFinish(q, 'a2', 'Финиш');
  assert.deepEqual(q.activities.map(a => a.start), ['t1', 't2']);
  assert.deepEqual(q.edges.map(e => `${e.from}>${e.to}`), ['t1>t3', 't3>end1', 't2>t4', 't4>end2']);
  q = E.moveTask(q, 't4', -1); // inside a2 only
  assert.deepEqual(E.tasksOf(q, 'a2').map(t => t.id), ['t4', 't2']);
  q = E.moveTaskTo(q, 't4', 'a1');
  assert.deepEqual([E.tasksOf(q, 'a1').map(t => t.id), E.tasksOf(q, 'a2').map(t => t.id)], [['t1', 't3', 't4'], ['t2']]);
  q = E.updateActivity(q, 'a2', {launch: 'block', title: 'Гонка'});
  assert.deepEqual([q.activities[1].launch, q.activities[1].title], ['block', 'Гонка']);
  q = E.updateTask(q, 't2', {hidden: true}); // an egg of a2 survives the removal of a2
  q = E.removeActivity(q, 'a2');
  assert.deepEqual(q.activities.map(a => a.id), ['a1']);
  assert.deepEqual(q.nodes.map(n => n.id), ['t1', 't3', 't4', 'end1', 't2']);
  assert.equal(q.nodes.find(n => n.id === 't2').activity, undefined);
});

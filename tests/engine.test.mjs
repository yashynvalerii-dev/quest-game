// Game engine (public/engine/*): the demo quest at an invented area, played step by step.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {newGame, apply, viewOf} = await import('../public/engine/game.js');
const {demoQuest} = await import('../public/engine/demo.js');
const {toV2, normalizeAnswer, durationMs} = await import('../public/engine/v2.js');
const {arrivalStep} = await import('../public/engine/arrival.js');
const {evaluate, localClock} = await import('../public/engine/conditions.js');
const {enqueue, flush, receive, createClock} = await import('../public/engine/sync.js');

const BBOX = {south: 10, west: 20, north: 10.01, east: 20.015};
const Q = demoQuest(BBOX);
const node = id => Q.nodes.find(n => n.id === id);
const T0 = Date.UTC(2026, 10, 21, 10, 0); // a Saturday, 11:00 in Erfurt

// Play helpers: each step returns the notes; the state lives in `g`.
function player() {
  let st = newGame(Q, 'p1');
  let t = T0;
  const notes = [];
  const run = ev => { const r = apply(Q, st, {at: t, ...ev}); st = r.state; notes.push(...r.notes); return r.notes; };
  return {
    get st() { return st; }, notes,
    wait(ms) { t += ms; return run({type: 'tick'}); },
    run,
    stand(place, seconds = 3, accuracy = 4) { // good GPS at the place for a few seconds
      let out = [];
      for (let i = 0; i <= seconds; i++) { out = out.concat(run({type: 'gps', lat: place.lat, lon: place.lon, accuracy})); t += 1000; }
      return out;
    },
  };
}

test('helpers: answers, durations, only the current format plays', () => {
  assert.equal(normalizeAnswer(' Johannes-Platz ёлка '), 'johannesplatzелка');
  assert.equal(durationMs('15m'), 900000);
  assert.equal(durationMs('x'), null);
  assert.equal(toV2({format: 'quest-game/scenario', formatVersion: 1}), null, 'old formats are not read');
  assert.deepEqual(toV2(toV2(Q)), toV2(Q));
  assert.equal(toV2(Q).start, undefined, 'the old line became an activity');
  assert.equal(toV2(Q).activities[0].start, Q.start);
  assert.equal(toV2({format: 'x'}), null);
});

test('arrival: fresh, accurate, steady for 2 s, leaves only past the buffer', () => {
  const place = {lat: 10, lon: 20, radiusM: 20, playerRadiusM: 10, exitBufferPct: 20};
  const fix = (dLatM, acc, at) => ({lat: 10 + dLatM / 111195, lon: 20, accuracy: acc, at});
  let s = arrivalStep(place, fix(0, 5, 0), 0);
  assert.equal(s.inside, false, 'not yet steady');
  s = arrivalStep(place, fix(0, 5, 2000), 2000, s);
  assert.equal(s.inside, true);
  s = arrivalStep(place, fix(33, 5, 3000), 3000, s);
  assert.equal(s.inside, true, '33 m < 30 m × 1.2');
  s = arrivalStep(place, fix(37, 5, 4000), 4000, s);
  assert.equal(s.inside, false);
  assert.equal(arrivalStep(place, fix(0, 40, 0), 0).valid, false, 'too inaccurate');
  assert.equal(arrivalStep(place, fix(0, 5, 0), 20000).valid, false, 'too old');
});

test('conditions: flags, counters, time windows, idle, nesting', () => {
  const ctx = {vars: {amulet: 'given', trust: 3}, now: T0, since: T0 - 600000, result: {answer: 'wrong', checks: {code: 'ok'}}};
  assert.equal(evaluate({flag: 'amulet', is: 'given'}, ctx), true);
  assert.equal(evaluate({counter: 'trust', '>=': 3}, ctx), true);
  assert.equal(evaluate({all: [{answer: 'wrong'}, {check: 'code'}]}, ctx), true);
  assert.equal(evaluate({idle: '10m'}, ctx), true);
  assert.equal(evaluate({idle: '11m'}, ctx), false);
  assert.deepEqual(localClock(T0), {minutes: 11 * 60, day: 6});
  assert.equal(evaluate({time: {from: '10:00', to: '18:00', days: [6, 7]}}, ctx), true);
  assert.equal(evaluate({time: {days: [1]}}, ctx), false);
  assert.equal(evaluate({not: {flag: 'none'}}, ctx), true);
  assert.equal(evaluate({unknown: 1}, ctx), false);
  assert.equal(evaluate({script: 'boom'}, {...ctx, scripts: {boom: () => { throw new Error('x'); }}}), false);
});

test('demo, the good ending: GPS + confirm, choice with effects, code check, 2 of 3 giants, timed points', () => {
  const p = player();
  p.run({type: 'start'});
  assert.deepEqual(Object.keys(p.st.active).sort(), ['egg', 't1'], 'the egg waits silently');
  assert.deepEqual(viewOf(Q, p.st).items.map(i => i.id), ['t1'], 'the egg is not shown');
  assert.equal(p.run({type: 'confirm', node: 't1'})[0].reason, 'not-inside');
  assert.ok(p.stand(node('t1').place).some(n => n.type === 'arrived'));
  p.run({type: 'confirm', node: 't1'});
  assert.equal(p.st.done.t1.points, 10, 'within the 10 min norm');
  assert.deepEqual(viewOf(Q, p.st).items[0].options.map(o => o.id), ['t2', 't3']);
  p.run({type: 'choose', node: 'c1', option: 't3'});
  assert.deepEqual(p.st.vars, {path: 'scrolls', trust: 1});
  assert.ok(!p.st.active.c1, 'the other path is closed');
  p.run({type: 'submit', node: 't3', kind: 'code', value: 'johannes platz'});
  assert.ok(p.st.done.t3, 'any one check is enough');
  assert.deepEqual(Object.keys(p.st.active).sort(), ['egg', 'g1', 'g2', 'g3', 'p1']);
  p.stand(node('g1').place); p.run({type: 'confirm', node: 'g1'});
  p.stand(node('g3').place); p.run({type: 'confirm', node: 'g3'});
  assert.ok(!p.st.active.g2, 'two of three are enough, the third closes');
  assert.equal(p.st.finished.node, 'endGood');
  assert.ok(p.st.diary.some(d => d.kind === 'message' && d.node === 'm1'));
  assert.equal(p.st.points, 10 + 15 + 5 + 5);
  assert.equal(p.run({type: 'confirm', node: 'g2'})[0].type, 'refused'); // Free Play: the chain is over (the world is not)
});

test('demo, the bad ending: wrong answers run out, hints cost points, late points shrink', () => {
  const p = player();
  p.run({type: 'start'});
  p.wait(3 * 60000 + 1000);
  assert.equal(p.st.active.t1.hints.length, 1, 'free hint after 3 idle minutes');
  assert.deepEqual(viewOf(Q, p.st).items[0].nextHint, {index: 1, cost: 5});
  p.run({type: 'hint', node: 't1', index: 1});
  assert.equal(p.st.points, -5);
  p.wait(10 * 60000);
  p.stand(node('t1').place); p.run({type: 'confirm', node: 't1'});
  assert.equal(p.st.done.t1.points, 6, '13 min 5 s: every started late minute costs 1 (10 − 4), never below 3');
  p.run({type: 'choose', node: 'c1', option: 't2'});
  for (const v of ['5', '6']) assert.equal(p.run({type: 'submit', node: 't2', kind: 'answer', value: v})[0].type, 'wrong');
  const last = p.run({type: 'submit', node: 't2', kind: 'answer', value: '8'});
  assert.ok(last.some(n => n.type === 'failed'));
  assert.equal(p.st.vars.trust, 0, 'the "right answer" edge was not taken');
  p.stand(node('g1').place); p.run({type: 'confirm', node: 'g1'});
  p.stand(node('g2').place); p.run({type: 'confirm', node: 'g2'});
  assert.equal(p.st.finished.node, 'endBad');
});

test('easter egg shows itself on the spot; organizer gives a reserve task and a message', () => {
  const p = player();
  p.run({type: 'start'});
  p.stand(node('egg').place);
  assert.ok(viewOf(Q, p.st).items.some(i => i.id === 'egg'));
  p.run({type: 'confirm', node: 'egg'});
  assert.equal(p.st.done.egg.points, 20);
  assert.deepEqual(viewOf(Q, p.st).eggs, {found: 1, total: 1});
  p.run({type: 'organizer', action: 'give', node: 'r1'});
  assert.ok(p.st.active.r1);
  p.stand(node('r1').place); p.run({type: 'confirm', node: 'r1'});
  assert.ok(p.st.done.r1 && !p.st.finished, 'an extra task ends by itself, the game goes on');
  p.run({type: 'organizer', action: 'message', text: 'Площадь перекрыта'});
  assert.equal(p.st.diary.at(-1).text, 'Площадь перекрыта');
});

test('state is plain JSON: save, reload, continue; refused events change nothing', () => {
  const p = player();
  p.run({type: 'start'});
  p.stand(node('t1').place);
  const saved = JSON.parse(JSON.stringify(p.st));
  const r = apply(Q, saved, {type: 'confirm', node: 't1', at: T0 + 10000});
  assert.ok(r.state.done.t1);
  const before = JSON.stringify(r.state);
  const bad = apply(Q, r.state, {type: 'choose', node: 'c1', option: 'nope', at: T0 + 11000});
  assert.equal(bad.notes[0].reason, 'no-such-option');
  assert.deepEqual(bad.state.active, JSON.parse(before).active);
  assert.equal(apply(Q, newGame(Q), {type: 'confirm', node: 't1', at: 0}).notes[0].reason, 'not-started');
});

test('outbox: stable ids, resend after a failure never doubles; clock ignores the phone clock', async () => {
  let box = {};
  box = enqueue(box, 'p1', {type: 'start'});
  box = enqueue(box, 'p1', {type: 'confirm', node: 't1'});
  await assert.rejects(flush(box, async () => { throw new Error('offline'); }));
  let server = [];
  const send = async items => { const r = receive(server, items); server = r.store; return r.acked; };
  const lost = await flush(box, async items => { await send(items); return []; }); // stored, but the answer was lost
  assert.equal(lost.items.length, 2);
  const after = await flush(lost, send);
  assert.equal(after.items.length, 0);
  assert.deepEqual(server.map(e => e.id), ['p1:1', 'p1:2']);

  let mono = 0, wall = 1000000;
  const clock = createClock({mono: () => mono, wall: () => wall});
  mono = 5000;
  wall += 3600000; // somebody moves the phone's clock one hour forward
  assert.equal(clock.now(), 1005000);
  assert.ok(clock.driftMin() > 59);
  clock.syncServer(2000000);
  mono = 6000;
  assert.equal(clock.now(), 2001000);
  clock.setSpeed(10);
  mono = 7000;
  assert.equal(clock.now(), 2011000);
});

test('lab run report: players and journal, no coordinates', async () => {
  const {buildLabReport} = await import('../public/lab/report.js');
  const p = player();
  p.run({type: 'start'});
  p.stand(node('t1').place); p.run({type: 'confirm', node: 't1'});
  const rep = buildLabReport({quest: Q, players: [{id: 'p1', name: 'Игрок 1', online: true, outbox: {items: [{}]}, state: p.st, pos: {lat: 10, lon: 20}}],
    log: [{at: T0, player: 'p1', text: 'открыто: Старт', kind: 'opened'}], gpsMode: 'ideal', speed: 10, now: T0});
  assert.equal(rep.players[0].done[0].title, 'Сбор у Каменного леса');
  assert.equal(rep.players[0].queued, 1);
  assert.deepEqual(rep.players[0].now, ['Две тропы']);
  assert.equal(rep.journal[0].who, 'Игрок 1');
  const text = JSON.stringify(rep);
  assert.doesNotMatch(text, /"(lat|lon)"/);
  assert.doesNotMatch(text, /\d+\.\d{5,}/);
});

test('lab run files: the documented example passes on the demo quest; wrong expectations fail clearly', async () => {
  const {runLab, checkRunFile} = await import('../public/engine/runner.js');
  const {readFileSync} = await import('node:fs');
  const doc = readFileSync(new URL('../docs/LAB_RUN_FORMAT.md', import.meta.url), 'utf8');
  const file = JSON.parse(doc.match(/```json\n([\s\S]*?)\n```/)[1]);
  const ok = runLab(Q, file);
  assert.equal(ok.ok, true, JSON.stringify(ok.results.filter(r => !r.pass)));
  assert.equal(ok.states.p1.finished.node, 'endGood');

  const bad = structuredClone(file);
  bad.steps.at(-1).expect = {finished: 'endBad', points: 99};
  bad.steps.splice(2, 1); // no confirm at t1: the choice never opens
  const r = runLab(Q, bad);
  assert.equal(r.ok, false);
  assert.ok(r.results.some(x => !x.pass && /refused: no-such-option/.test(x.detail)));
  assert.ok(r.results.at(-1).detail.includes('finished: no (want endBad)'));

  const two = {format: 'quest-game/lab-run', version: 1, players: ['a', 'b'], steps: [
    {player: 'a', do: 'start'}, {player: 'b', do: 'start'}, {do: 'wait', minutes: 4},
    {player: 'a', expect: {open: ['t1']}}, {player: 'a', do: 'confirm', node: 't1', expect: {refused: 'not-inside'}},
    {player: 'b', do: 'at', node: 't1'}, {player: 'b', do: 'confirm', node: 't1'}, {player: 'b', expect: {done: ['t1'], open: ['c1']}},
    {player: 'a', do: 'hint', node: 't1'}, {player: 'a', expect: {points: -5}}]};
  const r2 = runLab(Q, two);
  assert.equal(r2.ok, true, JSON.stringify(r2.results.filter(x => !x.pass)));
  assert.deepEqual(checkRunFile({format: 'x', version: 1, steps: [{do: 'fly'}]}), ['format', 'step 1: unknown do "fly"']);
});

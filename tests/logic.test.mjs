// K1 of the scenario language (docs/SCENARIO_LANGUAGE.md): JsonLogic formulas and typed variables.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const {isLogic, calc, truthy, checkLogic} = await import('../public/engine/logic.js');
const {evaluate} = await import('../public/engine/conditions.js');
const {newGame, apply} = await import('../public/engine/game.js');
const {validateQuest} = await import('../public/quest/format.js');
const {nodeRedToQuest} = await import('../public/quest/nodered.js');

test('formulas: arithmetic, comparison, lists; errors give null, never thrown', () => {
  const vars = {money: 100, weights: [0.5, 2, 1], name: 'Лис'};
  assert.equal(calc({'+': [{var: 'money'}, 300]}, vars), 400);
  assert.equal(calc({reduce: [{var: 'weights'}, {'+': [{var: 'current'}, {var: 'accumulator'}]}, 0]}, vars), 3.5);
  assert.equal(calc({cat: ['Привет, ', {var: 'name'}]}, vars), 'Привет, Лис');
  assert.equal(calc({if: [{'>=': [{var: 'money'}, 50]}, 'богат', 'беден']}, vars), 'богат');
  assert.equal(calc(5, vars), 5); assert.equal(calc('maiden', vars), 'maiden');
  assert.ok(truthy({and: [{'<': [{var: 'money'}, 200]}, {in: ['Лис', {var: 'name'}]}]}, vars));
  assert.ok(!truthy({'>': [{var: 'missing'}, 1]}, vars));
  assert.deepEqual(calc({log: 1}, vars), {log: 1}); // not a formula for us: returned as plain data
  assert.ok(!isLogic({log: 1}) && !isLogic({a: 1, b: 2}) && isLogic({var: 'x'}));
});

test('formula check: known operations, declared variables; list items are not variables', () => {
  const vars = new Set(['money', 'prices']);
  assert.deepEqual(checkLogic({'+': [{var: 'money'}, 1]}, vars), []);
  assert.deepEqual(checkLogic({'+': [{var: 'gold'}, 1]}, vars), [{code: 'var.unknown', id: 'gold'}]);
  assert.deepEqual(checkLogic({map: [{var: 'prices'}, {'*': [{var: ''}, 2]}]}, vars), []);
  assert.deepEqual(checkLogic({reduce: [{var: 'prices'}, {'+': [{var: 'current'}, {var: 'accumulator'}]}, 0]}, vars), []);
  assert.deepEqual(checkLogic({'+': [{log: 1}, 1]}, vars), [{code: 'logic.unknown-op', op: 'log'}]);
});

test('conditions: JsonLogic next to the old forms', () => {
  const ctx = {vars: {trust: 3, path: 'maiden'}};
  assert.ok(evaluate({'>=': [{var: 'trust'}, 3]}, ctx));
  assert.ok(evaluate({all: [{flag: 'path', is: 'maiden'}, {'==': [{var: 'trust'}, 3]}]}, ctx)); // old "all" + formula inside
  assert.ok(!evaluate({not: {'>': [{var: 'trust'}, 5]}}, {vars: {trust: 9}}));
  assert.ok(evaluate({counter: 'trust', '>=': 3}, ctx));
});

const quest = () => ({format: 'quest-game/scenario', formatVersion: 2, id: 'k1', title: 'K1', status: 'draft', participants: [], start: 't1', settings: {scoring: 'fixed', contact: 'x'},
  vars: [{id: 'money', kind: 'number', initial: 100}, {id: 'bag', kind: 'list'}, {id: 'brave', kind: 'bool'}, {id: 'nick', kind: 'text'}],
  nodes: [
    {id: 't1', type: 'task', title: 'Касса', text: 'Купить?', revision: 1, show: {mode: 'text'}, checks: {need: 'all', list: [{kind: 'answer', values: ['да']}]}},
    {id: 'rich', type: 'finish', text: 'Купил'}, {id: 'poor', type: 'finish', text: 'Не хватило'},
  ],
  edges: [
    {from: 't1', to: 'rich', when: {'>=': [{var: 'money'}, 50]},
      do: {set: {money: {'-': [{var: 'money'}, 50]}, bag: {merge: [{var: 'bag'}, ['🪼']]}, brave: true}, add: {money: {'*': [2, 5]}}}},
    {from: 't1', to: 'poor'},
  ]});

test('engine: a formula condition picks the exit; formula actions change typed variables', () => {
  const q = quest();
  assert.deepEqual(validateQuest(q).issues.filter(i => i.level === 'error'), []);
  let st = newGame(q, 'p1');
  assert.deepEqual(st.vars, {money: 100, bag: [], brave: false, nick: null});
  st = apply(q, st, {type: 'start', at: 1}).state;
  st = apply(q, st, {type: 'submit', node: 't1', kind: 'answer', value: 'да', at: 2}).state;
  assert.equal(st.finished?.node, 'rich');
  assert.deepEqual(st.vars, {money: 60, bag: ['🪼'], brave: true, nick: null});
  assert.deepEqual(newGame(q, 'p2').vars.bag, []); // each game its own list
});

test('validator: unknown variable or operation in a formula, wrong initial value for the type', () => {
  const q = quest();
  q.edges[0].when = {'>=': [{var: 'gold'}, 1]};
  q.edges[0].do.set.money = {'+': [{log: 1}, 1]};
  q.vars.push({id: 'n2', kind: 'number', initial: 'много'});
  const codes = validateQuest(q).issues.map(i => i.code);
  assert.ok(codes.includes('var.unknown') && codes.includes('edge.formula-bad') && codes.includes('var.initial'), codes.join());
});

test('Node-RED: variable types come from the qg quest window', () => {
  const r = nodeRedToQuest([{id: 'q', type: 'qg-quest', z: 'z', questId: 'k1', title: 'K1', wires: [['f']],
    vars: [{id: 'money', kind: 'number', initial: '100'}, {id: 'bag', kind: 'list', initial: 'нож; 2'}, {id: 'ok', kind: 'bool', initial: 'да'},
      {id: 'raw', kind: 'list', initial: '[1, "a"]'}, {id: 'nick', kind: 'text', initial: 'Лис'}, {id: 'trust', kind: 'counter', initial: '3'}]},
    {id: 'f', type: 'qg-finish', z: 'z', stepId: 'f', text: 'Конец'}]);
  assert.deepEqual(r.quest.vars, [{id: 'money', kind: 'number', initial: 100}, {id: 'bag', kind: 'list', initial: ['нож', 2]},
    {id: 'ok', kind: 'bool', initial: true}, {id: 'raw', kind: 'list', initial: [1, 'a']}, {id: 'nick', kind: 'text', initial: 'Лис'},
    {id: 'trust', kind: 'counter', initial: 3}]);
});

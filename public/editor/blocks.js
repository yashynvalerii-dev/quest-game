// Game blocks of the scenario editor (docs/SCENARIO_LANGUAGE.md): one block = one command of the game API
// (public/engine/script.js), so blocks → JavaScript is plain and code → blocks later is simple. Blockly's own
// blocks (logic, loops, maths, text, lists, functions) come with Blockly. Texts: public/locales/ru.js ('blk.*').
import {t} from '../i18n.js';

/** Event hats: block type → API handler; `step` — the handler takes a step. */
export const EVENT_BLOCKS = Object.freeze({
  qg_on_start: {api: 'onStart', step: false},
  qg_on_open: {api: 'onOpen', step: true},
  qg_on_arrive: {api: 'onArrive', step: true},
  qg_on_leave: {api: 'onLeave', step: true},
  qg_on_done: {api: 'onDone', step: true},
  qg_on_wrong: {api: 'onWrong', step: true},
  qg_on_finish: {api: 'onFinish', step: false},
  qg_on_get: {api: 'onGet', item: true},   // K2
  qg_on_lose: {api: 'onLose', item: true},
});

const ANY = '*';
const COLOR = {event: 30, action: 160, data: 290, item: 45};

/**
 * Register the game blocks and their JavaScript. ctx: {steps() → [[label, id]…], vars() → [[label, id]…]}
 * — the quest's steps and game variables for the dropdowns (read when a dropdown opens).
 */
export function defineGameBlocks(Blockly, js, ctx) {
  const stepOptions = (withAny) => () => {
    const list = ctx.steps();
    const out = withAny ? [[t('blk.any-step'), ANY], ...list] : list;
    return out.length ? out : [[t('blk.no-steps'), '']];
  };
  const varOptions = () => (ctx.vars().length ? ctx.vars() : [[t('blk.no-vars'), '']]);
  const itemOptions = () => (ctx.items?.().length ? ctx.items() : [[t('blk.no-items'), '']]);
  const quote = s => JSON.stringify(String(s ?? ''));
  const body = (block, name = 'DO') => js.statementToCode(block, name);

  for (const [type, ev] of Object.entries(EVENT_BLOCKS)) {
    Blockly.Blocks[type] = {
      init() {
        this.appendDummyInput().appendField(t(`blk.${type}`));
        if (ev.step) this.appendDummyInput().appendField(new Blockly.FieldDropdown(stepOptions(true)), 'STEP');
        if (ev.item) this.appendDummyInput().appendField(new Blockly.FieldDropdown(itemOptions), 'ITEM');
        this.appendStatementInput('DO').appendField(t('blk.do'));
        this.setColour(COLOR.event);
        this.setTooltip(t(`blk.${type}.tip`));
      },
    };
    js.forBlock[type] = block => {
      const step = ev.step ? block.getFieldValue('STEP') : ev.item ? block.getFieldValue('ITEM') : null;
      const head = (ev.step || ev.item) && step && step !== ANY ? `${ev.api}(${quote(step)}, function (step) {\n` : `${ev.api}(function (step) {\n`;
      return `${head}${body(block)}});\n`;
    };
  }

  const action = (type, build, gen) => {
    Blockly.Blocks[type] = {
      init() {
        build(this);
        this.setPreviousStatement(true); this.setNextStatement(true);
        this.setColour(COLOR.action);
        this.setTooltip(t(`blk.${type}.tip`));
      },
    };
    js.forBlock[type] = gen;
  };
  const value = (block, name, fallback, order = js.ORDER_NONE ?? 99) => js.valueToCode(block, name, order) || fallback;

  action('qg_say', b => b.appendValueInput('TEXT').appendField(t('blk.qg_say')),
    b => `say(${value(b, 'TEXT', "''")});\n`);
  action('qg_points', b => b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_points')),
    b => `points(${value(b, 'N', '0')});\n`);
  action('qg_open', b => b.appendDummyInput().appendField(t('blk.qg_open')).appendField(new Blockly.FieldDropdown(stepOptions(false)), 'STEP'),
    b => `open(${quote(b.getFieldValue('STEP'))});\n`);
  action('qg_set', b => b.appendValueInput('VALUE').appendField(t('blk.qg_set')).appendField(new Blockly.FieldDropdown(varOptions), 'VAR').appendField('='),
    b => `set(${quote(b.getFieldValue('VAR'))}, ${value(b, 'VALUE', 'null')});\n`);
  action('qg_add', b => b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_add')).appendField(new Blockly.FieldDropdown(varOptions), 'VAR').appendField(t('blk.by')),
    b => `add(${quote(b.getFieldValue('VAR'))}, ${value(b, 'N', '1')});\n`);

  const reporter = (type, build, output, gen) => {
    Blockly.Blocks[type] = {
      init() { build(this); this.setOutput(true, output); this.setColour(COLOR.data); this.setTooltip(t(`blk.${type}.tip`)); },
    };
    js.forBlock[type] = gen;
  };
  reporter('qg_get', b => b.appendDummyInput().appendField(t('blk.qg_get')).appendField(new Blockly.FieldDropdown(varOptions), 'VAR'), null,
    b => [`get(${quote(b.getFieldValue('VAR'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_random', b => b.appendDummyInput().appendField(t('blk.qg_random')), 'Number', () => ['random()', js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_step', b => b.appendDummyInput().appendField(t('blk.qg_step')), 'String', () => ['step', js.ORDER_ATOMIC ?? 0]);

  // K2 — items: one block = one API command (give, take, place, has, prop, setProp, backpack)
  const itemField = b => new Blockly.FieldDropdown(itemOptions);
  const paint = type => { const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.item); }; };
  action('qg_give', b => b.appendDummyInput().appendField(t('blk.qg_give')).appendField(itemField(b), 'ITEM'),
    b => `give(${quote(b.getFieldValue('ITEM'))});\n`);
  action('qg_take', b => b.appendDummyInput().appendField(t('blk.qg_take')).appendField(itemField(b), 'ITEM'),
    b => `take(${quote(b.getFieldValue('ITEM'))});\n`);
  action('qg_place', b => b.appendDummyInput().appendField(t('blk.qg_place')).appendField(itemField(b), 'ITEM')
    .appendField(t('blk.qg_place.at')).appendField(new Blockly.FieldDropdown(stepOptions(false)), 'STEP'),
  b => `place(${quote(b.getFieldValue('ITEM'))}, ${quote(b.getFieldValue('STEP'))});\n`);
  action('qg_set_prop', b => b.appendValueInput('VALUE').appendField(t('blk.qg_set_prop')).appendField(new Blockly.FieldTextInput('weight'), 'PROP')
    .appendField(t('blk.of-item')).appendField(itemField(b), 'ITEM').appendField('='),
  b => `setProp(${quote(b.getFieldValue('ITEM'))}, ${quote(b.getFieldValue('PROP'))}, ${value(b, 'VALUE', 'null')});\n`);
  reporter('qg_has', b => b.appendDummyInput().appendField(t('blk.qg_has')).appendField(itemField(b), 'ITEM'), 'Boolean',
    b => [`has(${quote(b.getFieldValue('ITEM'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_prop', b => b.appendDummyInput().appendField(t('blk.qg_prop')).appendField(new Blockly.FieldTextInput('weight'), 'PROP')
    .appendField(t('blk.of-item')).appendField(itemField(b), 'ITEM'), null,
  b => [`prop(${quote(b.getFieldValue('ITEM'))}, ${quote(b.getFieldValue('PROP'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_backpack', b => b.appendDummyInput().appendField(t('blk.qg_backpack')), 'Array', () => ['backpack()', js.ORDER_FUNCTION_CALL ?? 2]);
  for (const type of ['qg_give', 'qg_take', 'qg_place', 'qg_set_prop', 'qg_has', 'qg_prop', 'qg_backpack', 'qg_on_get', 'qg_on_lose']) paint(type);
}

/** The toolbox: game blocks first, then Blockly's standard categories. */
export function toolbox() {
  const block = type => ({kind: 'block', type});
  const shadowNum = n => ({shadow: {type: 'math_number', fields: {NUM: n}}});
  const shadowText = s => ({shadow: {type: 'text', fields: {TEXT: s}}});
  return {kind: 'categoryToolbox', contents: [
    {kind: 'category', name: t('blk.cat.events'), colour: String(COLOR.event), contents: Object.keys(EVENT_BLOCKS).map(block)},
    {kind: 'category', name: t('blk.cat.game'), colour: String(COLOR.action), contents: [
      {kind: 'block', type: 'qg_say', inputs: {TEXT: shadowText(t('blk.say-example'))}},
      {kind: 'block', type: 'qg_points', inputs: {N: shadowNum(10)}},
      block('qg_open'),
      {kind: 'block', type: 'qg_set', inputs: {VALUE: shadowNum(0)}},
      {kind: 'block', type: 'qg_add', inputs: {N: shadowNum(1)}},
      block('qg_get'), block('qg_random'), block('qg_step'),
    ]},
    {kind: 'category', name: t('blk.cat.items'), colour: String(COLOR.item), contents: [
      block('qg_give'), block('qg_take'), block('qg_place'), {kind: 'block', type: 'qg_set_prop', inputs: {VALUE: shadowNum(0)}},
      block('qg_has'), block('qg_prop'), block('qg_backpack'), block('qg_on_get'), block('qg_on_lose'),
    ]},
    {kind: 'sep'},
    {kind: 'category', name: t('blk.cat.logic'), categorystyle: 'logic_category', contents: ['controls_if', 'logic_compare', 'logic_operation', 'logic_negate', 'logic_boolean', 'logic_null', 'logic_ternary'].map(block)},
    {kind: 'category', name: t('blk.cat.loops'), categorystyle: 'loop_category', contents: ['controls_repeat_ext', 'controls_whileUntil', 'controls_for', 'controls_forEach', 'controls_flow_statements'].map(block)},
    {kind: 'category', name: t('blk.cat.math'), categorystyle: 'math_category', contents: ['math_number', 'math_arithmetic', 'math_single', 'math_round', 'math_modulo', 'math_constrain', 'math_random_int', 'math_number_property', 'math_on_list'].map(block)},
    {kind: 'category', name: t('blk.cat.text'), categorystyle: 'text_category', contents: ['text', 'text_join', 'text_length', 'text_isEmpty', 'text_indexOf', 'text_charAt', 'text_getSubstring', 'text_changeCase', 'text_trim'].map(block)},
    {kind: 'category', name: t('blk.cat.lists'), categorystyle: 'list_category', contents: ['lists_create_with', 'lists_repeat', 'lists_length', 'lists_isEmpty', 'lists_indexOf', 'lists_getIndex', 'lists_setIndex', 'lists_getSublist', 'lists_sort'].map(block)},
    {kind: 'category', name: t('blk.cat.vars'), categorystyle: 'variable_category', custom: 'VARIABLE'},
    {kind: 'category', name: t('blk.cat.functions'), categorystyle: 'procedure_category', custom: 'PROCEDURE'},
  ]};
}

/** Steps of a quest for the dropdowns: [[«№ · title», id]…] */
export function stepChoices(quest) {
  return (quest?.nodes || []).filter(n => n.type !== 'gather').map(n => [`${n.title || n.text?.slice(0, 30) || n.id} (${n.id})`, n.id]);
}
export function itemChoices(quest) {
  return (quest?.items || []).map(it => [`${it.icon || '📦'} ${it.title || it.id}`, it.id]);
}
export function varChoices(quest) {
  return (quest?.vars || []).map(v => [v.id, v.id]);
}

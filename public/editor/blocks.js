// Game blocks of the scenario editor (docs/SCENARIO_LANGUAGE.md): one block = one command of the game API
// (public/engine/script.js), so blocks → JavaScript is plain and code → blocks later is simple. Blockly's own
// blocks (logic, loops, maths, text, lists, functions) come with Blockly. Texts: public/locales/ru.js ('blk.*').
import {t} from '../i18n.js';
import {SOUNDS} from '../engine/sounds.js';
import {playSound} from '../ui/sounds.js';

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
  qg_on_answer: {api: 'onAnswer', ask: true}, // «вопрос игроку с вариантами»: the handler gets the answer
  qg_on_enter: {api: 'onEnter', zone: true},  // K3
  qg_on_exit: {api: 'onExit', zone: true},
  qg_on_timer: {api: 'onTimer', timer: true},
  qg_on_command: {api: 'onCommand', command: true}, // K4: onCommand(obj, cmd, function (target) {…})
  qg_on_close: {api: 'onClose', popup: true},       // «сообщение на экране» closed by the player
  qg_on_dialog_end: {api: 'onDialogEnd', char: true}, // an Ink talk with a character ended
  qg_on_ping: {api: 'onPing', ping: true}, // stage 5a: a team ping arrived (the handler's step = who)
  qg_on_act_start: {api: 'onActivityStart', act: true}, // Free Play 2б: an activity started
  qg_on_act_end: {api: 'onActivityEnd', act: true, result: true}, // …ended: any / done / failed
});

const ANY = '*';
const COLOR = {event: 30, action: 160, data: 290, item: 45, zone: 200, char: 330, act: 260, hud: 180, fog: 240};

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
  const zoneOptions = () => (ctx.zones?.().length ? ctx.zones() : [[t('blk.no-zones'), '']]);
  const hudOptions = () => (ctx.hud?.().length ? ctx.hud() : [[t('blk.no-hud'), '']]);
  const actOptions = () => (ctx.acts?.().length ? ctx.acts() : [[t('blk.no-acts'), '']]);
  const charOptions = () => (ctx.chars?.().length ? ctx.chars() : [[t('blk.no-chars'), '']]);
  const classOptions = () => (ctx.classes?.().length ? ctx.classes() : [[t('blk.no-classes'), '']]);
  // a button may be heard on one thing or on every thing of a class (item classes, 2026-12-06)
  const objOptions = () => { const l = [...(ctx.chars?.() || []), ...(ctx.items?.() || []), ...(ctx.classes?.() || []).map(([label, id]) => [t('blk.class-any', label), id])]; return l.length ? l : [[t('blk.no-chars'), '']]; };
  const placeOptions = () => { const l = [...ctx.steps(), ...(ctx.zones?.() || [])]; return l.length ? l : [[t('blk.no-steps'), '']]; };
  const quote = s => JSON.stringify(String(s ?? ''));
  const body = (block, name = 'DO') => js.statementToCode(block, name);

  for (const [type, ev] of Object.entries(EVENT_BLOCKS)) {
    Blockly.Blocks[type] = {
      init() {
        this.appendDummyInput().appendField(t(`blk.${type}`));
        if (ev.step) this.appendDummyInput().appendField(new Blockly.FieldDropdown(stepOptions(true)), 'STEP');
        if (ev.item) this.appendDummyInput().appendField(new Blockly.FieldDropdown(itemOptions), 'ITEM');
        if (ev.ask) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.ask-name')), 'ASK');
        if (ev.zone) this.appendDummyInput().appendField(new Blockly.FieldDropdown(zoneOptions), 'ZONE');
        if (ev.timer) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.timer-name')), 'TIMER');
        if (ev.act) this.appendDummyInput().appendField(new Blockly.FieldDropdown(actOptions), 'ACT');
        if (ev.result) this.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.act.any'), ANY], [t('blk.act.done'), 'done'], [t('blk.act.failed'), 'failed']]), 'RESULT');
        if (ev.char) this.appendDummyInput().appendField(new Blockly.FieldDropdown(charOptions), 'CHAR');
        if (ev.ping) this.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.ping.any'), ANY], ...['here', 'danger', 'found', 'help'].map(k => [t(`play.ping.${k}`), k])]), 'PING');
        if (ev.popup) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.popup-name')), 'POPUP');
        if (ev.command) this.appendDummyInput().appendField(new Blockly.FieldTextInput('talk'), 'CMD').appendField(t('blk.at')).appendField(new Blockly.FieldDropdown(objOptions), 'OBJ');
        this.appendStatementInput('DO').appendField(t('blk.do'));
        this.setColour(COLOR.event);
        this.setTooltip(t(`blk.${type}.tip`));
      },
    };
    js.forBlock[type] = block => {
      if (ev.act) {
        const r = ev.result ? block.getFieldValue('RESULT') : ANY;
        const inner = r && r !== ANY ? `  if (step === ${quote(r)}) {\n${body(block).replace(/^/gm, '  ')}  }\n` : body(block);
        return `${ev.api}(${quote(block.getFieldValue('ACT'))}, function (step) {\n${inner}});\n`;
      }
      if (ev.command) return `onCommand(${quote(block.getFieldValue('OBJ'))}, ${quote(block.getFieldValue('CMD'))}, function (step, obj) {\n${body(block)}});\n`;
      const key = ev.step ? 'STEP' : ev.item ? 'ITEM' : ev.ask ? 'ASK' : ev.zone ? 'ZONE' : ev.timer ? 'TIMER' : ev.popup ? 'POPUP' : ev.char ? 'CHAR' : ev.ping ? 'PING' : null;
      const step = key ? block.getFieldValue(key) : null;
      const head = key && step && step !== ANY ? `${ev.api}(${quote(step)}, function (step) {\n` : `${ev.api}(function (step) {\n`;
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
  // «Сообщение на экране» (scenario department 2026-12-02): one block, the mode is a choice — until OK or N seconds;
  // a title (optional) and «в дневник». The plain «сообщение» (qg_say) stays the diary-only message.
  action('qg_popup', b => {
    b.appendDummyInput().appendField(t('blk.qg_popup')).appendField(new Blockly.FieldTextInput(t('blk.popup-name')), 'POPUP')
      .appendField(new Blockly.FieldDropdown([[t('blk.qg_popup.ok'), 'ok'], [t('blk.qg_popup.timed'), 'timed']]), 'MODE')
      .appendField(new Blockly.FieldNumber(5, 1, 3600, 1), 'SEC').appendField(t('blk.seconds'));
    b.appendValueInput('TEXT').appendField(t('blk.qg_popup.text'));
    b.appendValueInput('TITLE').appendField(t('blk.qg_popup.title'));
    b.appendDummyInput().appendField(new Blockly.FieldCheckbox('TRUE'), 'DIARY').appendField(t('blk.qg_popup.diary'));
  }, b => {
    const title = js.valueToCode(b, 'TITLE', js.ORDER_NONE ?? 99);
    const opts = [b.getFieldValue('MODE') === 'timed' ? `seconds: ${Number(b.getFieldValue('SEC')) || 5}` : null,
      title ? `title: ${title}` : null, b.getFieldValue('DIARY') === 'FALSE' ? 'diary: false' : null].filter(Boolean);
    return `popup(${quote(b.getFieldValue('POPUP'))}, ${value(b, 'TEXT', "''")}${opts.length ? `, {${opts.join(', ')}}` : ''});\n`;
  });
  action('qg_end_game', b => b.appendValueInput('TEXT').appendField(t('blk.qg_end_game')), b => `endGame(${value(b, 'TEXT', "''")});\n`);
  action('qg_close_popup', b => b.appendDummyInput().appendField(t('blk.qg_close_popup')).appendField(new Blockly.FieldTextInput(t('blk.popup-name')), 'POPUP'),
    b => `closePopup(${quote(b.getFieldValue('POPUP'))});\n`);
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

  // «Вопрос игроку с вариантами» (Wherigo Input / MultipleChoice): buttons on the phone, the answer comes as an event.
  // Options are a list (built on the fly too — from the backpack); values (optional) — what the handler gets instead.
  action('qg_ask', b => {
    b.appendDummyInput().appendField(t('blk.qg_ask')).appendField(new Blockly.FieldTextInput(t('blk.ask-name')), 'ASK');
    b.appendValueInput('TEXT').appendField(t('blk.qg_ask.text'));
    b.appendValueInput('OPTIONS').setCheck('Array').appendField(t('blk.qg_ask.options'));
    b.appendValueInput('VALUES').setCheck('Array').appendField(t('blk.qg_ask.values'));
  }, b => {
    const values = js.valueToCode(b, 'VALUES', js.ORDER_NONE ?? 99);
    return `ask(${quote(b.getFieldValue('ASK'))}, ${value(b, 'TEXT', "''")}, ${value(b, 'OPTIONS', '[]')}${values ? `, ${values}` : ''});\n`;
  });
  action('qg_unask', b => b.appendDummyInput().appendField(t('blk.qg_unask')).appendField(new Blockly.FieldTextInput(t('blk.ask-name')), 'ASK'),
    b => `unask(${quote(b.getFieldValue('ASK'))});\n`);
  // K3 — zones and time (Wherigo Zone / ZTimer): a timer rings once after N seconds; zones are drawn in the studio.
  action('qg_timer', b => { b.appendDummyInput().appendField(t('blk.qg_timer')).appendField(new Blockly.FieldTextInput(t('blk.timer-name')), 'TIMER');
    b.appendValueInput('SEC').setCheck('Number').appendField(t('blk.qg_timer.after')); b.appendDummyInput().appendField(t('blk.seconds')); b.setInputsInline(true); },
  b => `timer(${quote(b.getFieldValue('TIMER'))}, ${value(b, 'SEC', '60')});\n`);
  action('qg_stop_timer', b => b.appendDummyInput().appendField(t('blk.qg_stop_timer')).appendField(new Blockly.FieldTextInput(t('blk.timer-name')), 'TIMER'),
    b => `stopTimer(${quote(b.getFieldValue('TIMER'))});\n`);
  reporter('qg_time_left', b => b.appendDummyInput().appendField(t('blk.qg_time_left')).appendField(new Blockly.FieldTextInput(t('blk.timer-name')), 'TIMER'), 'Number',
    b => [`timeLeft(${quote(b.getFieldValue('TIMER'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_in_zone', b => b.appendDummyInput().appendField(t('blk.qg_in_zone')).appendField(new Blockly.FieldDropdown(zoneOptions), 'ZONE'), 'Boolean',
    b => [`inZone(${quote(b.getFieldValue('ZONE'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_now', b => b.appendDummyInput().appendField(t('blk.qg_now')), 'Number', () => ['now()', js.ORDER_FUNCTION_CALL ?? 2]);
  // «уровни» on one ground (owner 2026-12-06): switch a zone off / on, show / hide it on the player's map
  for (const [type, api] of [['qg_zone_on', 'enableZone'], ['qg_zone_off', 'disableZone'], ['qg_zone_show', 'showZone'], ['qg_zone_hide', 'hideZone']]) {
    action(type, b => b.appendDummyInput().appendField(t(`blk.${type}`)).appendField(new Blockly.FieldDropdown(zoneOptions), 'ZONE'),
      b => `${api}(${quote(b.getFieldValue('ZONE'))});\n`);
  }
  // Туман войны (stage 3)
  const fogPlaces = () => [[t('blk.fog.player'), 'player'], ...placeOptions().filter(([, v]) => v), ...(ctx.chars?.() || [])];
  action('qg_fog_on', b => b.appendDummyInput().appendField(t('blk.qg_fog_on')), () => 'fogOn();\n');
  action('qg_fog_off', b => b.appendDummyInput().appendField(t('blk.qg_fog_off')), () => 'fogOff();\n');
  action('qg_fog_reveal', b => b.appendDummyInput().appendField(t('blk.qg_fog_reveal')).appendField(new Blockly.FieldDropdown(fogPlaces), 'PLACE'),
    b => `fogReveal(${quote(b.getFieldValue('PLACE'))});\n`);
  reporter('qg_fog_known', b => b.appendDummyInput().appendField(t('blk.qg_fog_known')).appendField(new Blockly.FieldDropdown(fogPlaces), 'PLACE')
    .appendField(new Blockly.FieldDropdown([[t('blk.fog.explored'), 'explored'], [t('blk.fog.seen'), 'seen'], [t('blk.fog.inferred'), 'inferred'], [t('blk.fog.unknown'), 'unknown']]), 'RANK'), 'Boolean',
  b => [`fogKnown(${quote(b.getFieldValue('PLACE'))}) === ${quote(b.getFieldValue('RANK'))}`, js.ORDER_EQUALITY ?? 9]);
  for (const type of ['qg_fog_on', 'qg_fog_off', 'qg_fog_reveal', 'qg_fog_known']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.fog); };
  }
  for (const type of ['qg_timer', 'qg_stop_timer', 'qg_time_left', 'qg_in_zone', 'qg_now', 'qg_zone_on', 'qg_zone_off', 'qg_zone_show', 'qg_zone_hide']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.zone); };
  }
  // K4 — characters and commands (Wherigo Character / Commands)
  const charBlock = (type, build, gen, isReporter = false, out = null) => {
    (isReporter ? (tp, b, g) => reporter(tp, b, out, g) : action)(type, build, gen);
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.char); };
  };
  charBlock('qg_show', b => b.appendDummyInput().appendField(t('blk.qg_show')).appendField(new Blockly.FieldDropdown(charOptions), 'CHAR'),
    b => `show(${quote(b.getFieldValue('CHAR'))});\n`);
  charBlock('qg_talk', b => b.appendDummyInput().appendField(t('blk.qg_talk')).appendField(new Blockly.FieldDropdown(charOptions), 'CHAR'),
    b => `talk(${quote(b.getFieldValue('CHAR'))});\n`);
  charBlock('qg_hide', b => b.appendDummyInput().appendField(t('blk.qg_hide')).appendField(new Blockly.FieldDropdown(charOptions), 'CHAR'),
    b => `hide(${quote(b.getFieldValue('CHAR'))});\n`);
  charBlock('qg_move_to', b => b.appendDummyInput().appendField(t('blk.qg_move_to')).appendField(new Blockly.FieldDropdown(charOptions), 'CHAR')
    .appendField(t('blk.qg_move_to.where')).appendField(new Blockly.FieldDropdown(placeOptions), 'WHERE'),
  b => `moveTo(${quote(b.getFieldValue('CHAR'))}, ${quote(b.getFieldValue('WHERE'))});\n`);
  charBlock('qg_enable_cmd', b => b.appendDummyInput().appendField(t('blk.qg_enable_cmd')).appendField(new Blockly.FieldTextInput('talk'), 'CMD')
    .appendField(t('blk.at')).appendField(new Blockly.FieldDropdown(objOptions), 'OBJ'),
  b => `enableCommand(${quote(b.getFieldValue('OBJ'))}, ${quote(b.getFieldValue('CMD'))});\n`);
  charBlock('qg_disable_cmd', b => b.appendDummyInput().appendField(t('blk.qg_disable_cmd')).appendField(new Blockly.FieldTextInput('talk'), 'CMD')
    .appendField(t('blk.at')).appendField(new Blockly.FieldDropdown(objOptions), 'OBJ'),
  b => `disableCommand(${quote(b.getFieldValue('OBJ'))}, ${quote(b.getFieldValue('CMD'))});\n`);
  charBlock('qg_is_near', b => b.appendDummyInput().appendField(t('blk.qg_is_near')).appendField(new Blockly.FieldDropdown(objOptions), 'OBJ'),
    b => [`isNear(${quote(b.getFieldValue('OBJ'))})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Boolean');
  charBlock('qg_target', b => b.appendDummyInput().appendField(t('blk.qg_target')), () => ['step', js.ORDER_ATOMIC ?? 0], true, null);
  charBlock('qg_command_obj', b => b.appendDummyInput().appendField(t('blk.qg_command_obj')), () => ['obj', js.ORDER_ATOMIC ?? 0], true, null);
  reporter('qg_answer', b => b.appendDummyInput().appendField(t('blk.qg_answer')), null, () => ['step', js.ORDER_ATOMIC ?? 0]);

  // Free Play 2б — activities: start / finish / fail one, ask how it stands
  const actBlock = (type, build, gen, isReporter = false, out = null) => {
    (isReporter ? (tp, b, g) => reporter(tp, b, out, g) : action)(type, build, gen);
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.act); };
  };
  for (const [type, api] of [['qg_act_start', 'startActivity'], ['qg_act_finish', 'finishActivity'], ['qg_act_fail', 'failActivity']]) {
    actBlock(type, b => b.appendDummyInput().appendField(t(`blk.${type}`)).appendField(new Blockly.FieldDropdown(actOptions), 'ACT'),
      b => `${api}(${quote(b.getFieldValue('ACT'))});\n`);
  }
  actBlock('qg_act_is', b => b.appendDummyInput().appendField(t('blk.qg_act_is')).appendField(new Blockly.FieldDropdown(actOptions), 'ACT')
    .appendField(new Blockly.FieldDropdown([[t('blk.act.running'), 'running'], [t('blk.act.done'), 'done'], [t('blk.act.failed'), 'failed'], [t('blk.act.idle'), 'idle']]), 'STATE'),
  b => [`activityState(${quote(b.getFieldValue('ACT'))}) === ${quote(b.getFieldValue('STATE'))}`, js.ORDER_EQUALITY ?? 9], true, 'Boolean');
  actBlock('qg_act_points', b => { b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_act_points'));
    b.appendDummyInput().appendField(t('blk.qg_act_points.to')).appendField(new Blockly.FieldDropdown(actOptions), 'ACT'); b.setInputsInline(true); },
  b => `points(${value(b, 'N', '0')}, ${quote(b.getFieldValue('ACT'))});\n`);
  actBlock('qg_act_score', b => b.appendDummyInput().appendField(t('blk.qg_act_score')).appendField(new Blockly.FieldDropdown(actOptions), 'ACT'),
    b => [`activityPoints(${quote(b.getFieldValue('ACT'))})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Number');
  actBlock('qg_act_time', b => b.appendDummyInput().appendField(t('blk.qg_act_time')).appendField(new Blockly.FieldDropdown(actOptions), 'ACT'),
    b => [`activityTime(${quote(b.getFieldValue('ACT'))})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Number');
  for (const type of ['qg_on_act_start', 'qg_on_act_end']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.act); };
  }

  // Free Play stage 4 — «Панель игрока»: values come by themselves; blocks show / hide, colour, maximum
  const hudBlock = (type, build, gen) => { action(type, build, gen); const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.hud); }; };
  hudBlock('qg_hud_show', b => b.appendDummyInput().appendField(t('blk.qg_hud_show')).appendField(new Blockly.FieldDropdown(hudOptions), 'IND'),
    b => `showIndicator(${quote(b.getFieldValue('IND'))});\n`);
  hudBlock('qg_hud_hide', b => b.appendDummyInput().appendField(t('blk.qg_hud_hide')).appendField(new Blockly.FieldDropdown(hudOptions), 'IND'),
    b => `hideIndicator(${quote(b.getFieldValue('IND'))});\n`);
  hudBlock('qg_hud_color', b => b.appendDummyInput().appendField(t('blk.qg_hud_color')).appendField(new Blockly.FieldDropdown(hudOptions), 'IND')
    .appendField(new Blockly.FieldDropdown([[t('blk.color.red'), '#e03131'], [t('blk.color.yellow'), '#f2b544'], [t('blk.color.green'), '#2f9e44'], [t('blk.color.blue'), '#1c7ed6'], [t('blk.color.violet'), '#7048e8'], [t('blk.color.grey'), '#868e96']]), 'COLOR'),
  b => `indicatorColor(${quote(b.getFieldValue('IND'))}, ${quote(b.getFieldValue('COLOR'))});\n`);
  hudBlock('qg_hud_max', b => { b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_hud_max')).appendField(new Blockly.FieldDropdown(hudOptions), 'IND'); },
    b => `indicatorMax(${quote(b.getFieldValue('IND'))}, ${value(b, 'N', '100')});\n`);

  // K2 — items: one block = one API command (give, take, place, has, prop, setProp, backpack). The item is a VALUE
  // (a shadow «предмет [▼]» by default), so any item fits in: one from the list, the loop's «элемент» over the
  // backpack, a variable (scenario department 30.11: «pass the chosen item to other blocks»).
  const paint = type => { const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.item); }; };
  const item = b => value(b, 'ITEM', "''");
  reporter('qg_item', b => b.appendDummyInput().appendField(new Blockly.FieldDropdown(itemOptions), 'ITEM'), 'String',
    b => [quote(b.getFieldValue('ITEM')), js.ORDER_ATOMIC ?? 0]);
  action('qg_give', b => b.appendValueInput('ITEM').appendField(t('blk.qg_give')), b => `give(${item(b)});\n`);
  action('qg_take', b => b.appendValueInput('ITEM').appendField(t('blk.qg_take')), b => `take(${item(b)});\n`);
  action('qg_place', b => { b.appendValueInput('ITEM').appendField(t('blk.qg_place'));
    b.appendDummyInput().appendField(t('blk.qg_place.at')).appendField(new Blockly.FieldDropdown(stepOptions(false)), 'STEP'); b.setInputsInline(true); },
  b => `place(${item(b)}, ${quote(b.getFieldValue('STEP'))});\n`);
  action('qg_set_prop', b => { b.appendDummyInput().appendField(t('blk.qg_set_prop')).appendField(new Blockly.FieldTextInput('weight'), 'PROP');
    b.appendValueInput('ITEM').appendField(t('blk.of-item')); b.appendValueInput('VALUE').appendField('='); b.setInputsInline(true); },
  b => `setProp(${item(b)}, ${quote(b.getFieldValue('PROP'))}, ${value(b, 'VALUE', 'null')});\n`);
  reporter('qg_has', b => b.appendValueInput('ITEM').appendField(t('blk.qg_has')), 'Boolean', b => [`has(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_prop', b => { b.appendDummyInput().appendField(t('blk.qg_prop')).appendField(new Blockly.FieldTextInput('price'), 'PROP');
    b.appendValueInput('ITEM').appendField(t('blk.of-item')); b.setInputsInline(true); }, null,
  b => [`prop(${item(b)}, ${quote(b.getFieldValue('PROP'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_title', b => b.appendValueInput('ITEM').appendField(t('blk.qg_title')), 'String', b => [`itemTitle(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_backpack', b => b.appendDummyInput().appendField(t('blk.qg_backpack')), 'Array', () => ['backpack()', js.ORDER_FUNCTION_CALL ?? 2]);
  // the instance's own look (owner 2026-12-06, the template = a class): title / icon / description of this one thing
  const LOOK = {title: 'setItemTitle', icon: 'setItemIcon', text: 'setItemText'};
  action('qg_set_look', b => { b.appendDummyInput().appendField(t('blk.qg_set_look'))
    .appendField(new Blockly.FieldDropdown([[t('blk.look.title'), 'title'], [t('blk.look.icon'), 'icon'], [t('blk.look.text'), 'text']]), 'WHAT');
    b.appendValueInput('ITEM').appendField(t('blk.of-item')); b.appendValueInput('VALUE').appendField('='); b.setInputsInline(true); },
  b => `${LOOK[b.getFieldValue('WHAT')] || 'setItemTitle'}(${item(b)}, ${value(b, 'VALUE', '""')});\n`);
  reporter('qg_look', b => { b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.look.icon'), 'icon'], [t('blk.look.text'), 'text']]), 'WHAT');
    b.appendValueInput('ITEM').appendField(t('blk.of-item')); b.setInputsInline(true); }, 'String',
  b => [`${b.getFieldValue('WHAT') === 'text' ? 'itemText' : 'itemIcon'}(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  // by kind (crafting, traders, «принеси 5»): how many things of a class the player has; take N of them, all or nothing
  reporter('qg_count_of', b => b.appendDummyInput().appendField(t('blk.qg_count_of')).appendField(new Blockly.FieldDropdown(classOptions), 'CLS'),
    'Number', b => [`countOf(${quote(b.getFieldValue('CLS'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  const takeOfBuild = b => { b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_take_of'));
    b.appendDummyInput().appendField(t('blk.qg_take_of.of')).appendField(new Blockly.FieldDropdown(classOptions), 'CLS'); b.setInputsInline(true); };
  const takeOfCode = b => `takeOf(${quote(b.getFieldValue('CLS'))}, ${value(b, 'N', '1')})`;
  reporter('qg_take_of', takeOfBuild, 'Boolean', b => [takeOfCode(b), js.ORDER_FUNCTION_CALL ?? 2]);
  action('qg_take_of_do', takeOfBuild, b => `${takeOfCode(b)};\n`);
  // navigation to a goal (owner 2026-12-06): one block per use — the arrow / «горячо-холодно» / detector, a marker
  const goalOptions = () => { const l = [...(ctx.zones?.() || []), ...(ctx.chars?.() || []), ...(ctx.items?.() || []), ...ctx.steps()]; return l.length ? l : [[t('blk.no-zones'), '']]; };
  action('qg_navigate', b => { b.appendDummyInput().appendField(t('blk.qg_navigate')).appendField(new Blockly.FieldDropdown(goalOptions), 'GOAL');
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.nav.arrow'), 'arrow'], [t('blk.nav.hotcold'), 'hotcold'], [t('blk.nav.detector'), 'detector']]), 'MODE');
    b.appendDummyInput().appendField(t('blk.nav.marker')).appendField(new Blockly.FieldDropdown([[t('blk.nav.marker.none'), 'none'], [t('blk.nav.marker.exact'), 'exact'], [t('blk.nav.marker.area'), 'area']]), 'MARKER');
    b.setInputsInline(true); },
  b => `navigate(${quote(b.getFieldValue('GOAL'))}, ${quote(b.getFieldValue('MODE'))}, ${quote(b.getFieldValue('MARKER'))});\n`);
  action('qg_nav_off', b => b.appendDummyInput().appendField(t('blk.qg_nav_off')), () => 'navOff();\n');
  reporter('qg_distance', b => b.appendDummyInput().appendField(t('blk.qg_distance')).appendField(new Blockly.FieldDropdown(goalOptions), 'GOAL'),
    'Number', b => [`distanceTo(${quote(b.getFieldValue('GOAL'))})`, js.ORDER_FUNCTION_CALL ?? 2]);
  for (const type of ['qg_navigate', 'qg_nav_off', 'qg_distance']) { const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.zone); }; }
  // team (stage 5a): whom the player sees on the map; may the team ping
  action('qg_show_mates', b => b.appendDummyInput().appendField(t('blk.qg_show_mates'))
    .appendField(new Blockly.FieldDropdown([[t('blk.mates.team'), 'team'], [t('blk.mates.all'), 'all'], [t('blk.mates.none'), 'none']]), 'MODE'),
  b => `showMates(${quote(b.getFieldValue('MODE'))});\n`);
  action('qg_allow_pings', b => b.appendDummyInput().appendField(t('blk.qg_allow_pings'))
    .appendField(new Blockly.FieldDropdown([[t('blk.pings.on'), 'true'], [t('blk.pings.off'), 'false']]), 'ON'),
  b => `allowPings(${b.getFieldValue('ON') === 'true'});\n`);
  // an interface sound (owner 2026-12-06): the list in words, choosing one plays it right in the studio
  const soundOptions = () => SOUNDS.map(n => { const [fam, num] = n.split('_'); return [`${t(`snd.${fam}`)} ${Number(num)}`, n]; });
  action('qg_sound', b => b.appendDummyInput().appendField(t('blk.qg_sound'))
    .appendField(new Blockly.FieldDropdown(soundOptions, v => { if (!b.isInFlyout && b.workspace?.rendered) playSound(v, {force: true}); return v; }), 'NAME'),
  b => `sound(${quote(b.getFieldValue('NAME'))});\n`);
  // hidden on the map (search spots, loot): found only nearby — «Рядом» with «Взять»
  action('qg_item_hidden', b => { b.appendValueInput('ITEM').appendField(t('blk.qg_item_hidden'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.qg_item_hidden.hide'), 'true'], [t('blk.qg_item_hidden.show'), 'false']]), 'HOW'); b.setInputsInline(true); },
  b => `setItemHidden(${item(b)}, ${b.getFieldValue('HOW') === 'true'});\n`);
  // copies of an item (scenario department 2026-12-02): «создать из шаблона» gives the new copy's id (as a value to
  // keep in a variable, or as a plain command); «уничтожить копию»; «шаблон предмета»
  const whereOptions = () => [[t('blk.qg_spawn.player'), 'player'], [t('blk.qg_spawn.nowhere'), 'nowhere'], ...(ctx.zones?.() || []), ...ctx.steps()];
  const spawnBuild = b => b.appendDummyInput().appendField(t('blk.qg_spawn')).appendField(new Blockly.FieldDropdown(classOptions), 'TPL')
    .appendField(t('blk.qg_spawn.where')).appendField(new Blockly.FieldDropdown(whereOptions), 'WHERE');
  const spawnCode = b => `spawn(${quote(b.getFieldValue('TPL'))}, ${quote(b.getFieldValue('WHERE'))})`;
  reporter('qg_spawn', spawnBuild, 'String', b => [spawnCode(b), js.ORDER_FUNCTION_CALL ?? 2]);
  action('qg_spawn_do', spawnBuild, b => `${spawnCode(b)};\n`);
  action('qg_destroy', b => b.appendValueInput('ITEM').appendField(t('blk.qg_destroy')), b => `destroy(${item(b)});\n`);
  reporter('qg_template_of', b => b.appendValueInput('ITEM').appendField(t('blk.qg_template_of')), 'String', b => [`templateOf(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  for (const type of ['qg_item', 'qg_give', 'qg_take', 'qg_place', 'qg_set_prop', 'qg_has', 'qg_prop', 'qg_title', 'qg_backpack', 'qg_on_get', 'qg_on_lose',
    'qg_spawn', 'qg_spawn_do', 'qg_destroy', 'qg_template_of', 'qg_set_look', 'qg_look', 'qg_item_hidden', 'qg_count_of', 'qg_take_of', 'qg_take_of_do']) paint(type);
}

/** The toolbox: game blocks first, then Blockly's standard categories. */
export function toolbox() {
  const block = type => ({kind: 'block', type});
  const shadowNum = n => ({shadow: {type: 'math_number', fields: {NUM: n}}});
  const shadowText = s => ({shadow: {type: 'text', fields: {TEXT: s}}});
  const withItem = (type, inputs = {}) => ({kind: 'block', type, inputs: {ITEM: {shadow: {type: 'qg_item'}}, ...inputs}});
  return {kind: 'categoryToolbox', contents: [
    {kind: 'category', name: t('blk.cat.events'), colour: String(COLOR.event), contents: Object.keys(EVENT_BLOCKS).map(block)},
    {kind: 'category', name: t('blk.cat.game'), colour: String(COLOR.action), contents: [
      {kind: 'block', type: 'qg_say', inputs: {TEXT: shadowText(t('blk.say-example'))}},
      {kind: 'block', type: 'qg_popup', inputs: {TEXT: shadowText(t('blk.say-example'))}}, block('qg_on_close'), block('qg_close_popup'), block('qg_sound'),
      {kind: 'block', type: 'qg_end_game', inputs: {TEXT: shadowText(t('play.ended'))}},
      {kind: 'block', type: 'qg_points', inputs: {N: shadowNum(10)}},
      block('qg_open'),
      {kind: 'block', type: 'qg_set', inputs: {VALUE: shadowNum(0)}},
      {kind: 'block', type: 'qg_add', inputs: {N: shadowNum(1)}},
      block('qg_get'), block('qg_random'), block('qg_step'),
    ]},
    {kind: 'category', name: t('blk.cat.ask'), colour: String(COLOR.event), contents: [
      {kind: 'block', type: 'qg_ask', inputs: {TEXT: shadowText(t('blk.ask-example')),
        OPTIONS: {block: {type: 'lists_create_with', extraState: {itemCount: 2},
          inputs: {ADD0: shadowText(t('blk.ask-yes')), ADD1: shadowText(t('blk.ask-no'))}}}}},
      block('qg_on_answer'), block('qg_answer'), block('qg_unask'),
    ]},
    {kind: 'category', name: t('blk.cat.acts'), colour: String(COLOR.act), contents: [
      block('qg_act_start'), block('qg_act_finish'), block('qg_act_fail'), block('qg_act_is'),
      {kind: 'block', type: 'qg_act_points', inputs: {N: shadowNum(10)}}, block('qg_act_score'), block('qg_act_time'),
      block('qg_on_act_start'), block('qg_on_act_end'),
    ]},
    {kind: 'category', name: t('blk.cat.fog'), colour: String(COLOR.fog), contents: [
      block('qg_fog_on'), block('qg_fog_off'), block('qg_fog_reveal'), block('qg_fog_known'),
    ]},
    {kind: 'category', name: t('blk.cat.hud'), colour: String(COLOR.hud), contents: [
      block('qg_hud_show'), block('qg_hud_hide'), block('qg_hud_color'), {kind: 'block', type: 'qg_hud_max', inputs: {N: shadowNum(100)}},
    ]},
    {kind: 'category', name: t('blk.cat.chars'), colour: String(COLOR.char), contents: [
      block('qg_on_command'), block('qg_target'), block('qg_command_obj'), block('qg_is_near'), block('qg_show'), block('qg_hide'), block('qg_move_to'), block('qg_talk'), block('qg_on_dialog_end'),
      block('qg_enable_cmd'), block('qg_disable_cmd'),
    ]},
    {kind: 'category', name: t('blk.cat.team'), colour: '120', contents: [block('qg_show_mates'), block('qg_allow_pings'), block('qg_on_ping')]},
    {kind: 'category', name: t('blk.cat.zones'), colour: String(COLOR.zone), contents: [
      block('qg_on_enter'), block('qg_on_exit'), block('qg_in_zone'),
      block('qg_zone_on'), block('qg_zone_off'), block('qg_zone_show'), block('qg_zone_hide'),
      block('qg_navigate'), block('qg_nav_off'), block('qg_distance'),
      {kind: 'block', type: 'qg_timer', inputs: {SEC: shadowNum(60)}}, block('qg_on_timer'), block('qg_stop_timer'), block('qg_time_left'), block('qg_now'),
    ]},
    {kind: 'category', name: t('blk.cat.items'), colour: String(COLOR.item), contents: [
      withItem('qg_give'), withItem('qg_take'), withItem('qg_place'), withItem('qg_set_prop', {VALUE: shadowNum(0)}),
      withItem('qg_has'), withItem('qg_prop'), withItem('qg_title'), withItem('qg_set_look', {VALUE: shadowText('Шестерёнка')}), withItem('qg_look'), withItem('qg_item_hidden'), block('qg_count_of'), {kind: 'block', type: 'qg_take_of', inputs: {N: shadowNum(3)}}, {kind: 'block', type: 'qg_take_of_do', inputs: {N: shadowNum(3)}}, block('qg_item'), block('qg_backpack'), block('qg_on_get'), block('qg_on_lose'),
      block('qg_spawn'), block('qg_spawn_do'), withItem('qg_destroy'), withItem('qg_template_of'),
    ]},
    {kind: 'sep'},
    {kind: 'category', name: t('blk.cat.logic'), categorystyle: 'logic_category', contents: ['controls_if', 'logic_compare', 'logic_operation', 'logic_negate', 'logic_boolean', 'logic_null', 'logic_ternary'].map(block)},
    {kind: 'category', name: t('blk.cat.loops'), categorystyle: 'loop_category', contents: ['controls_repeat_ext', 'controls_whileUntil', 'controls_for', 'controls_forEach', 'controls_flow_statements'].map(block)},
    {kind: 'category', name: t('blk.cat.math'), categorystyle: 'math_category', contents: ['math_number', 'math_arithmetic', 'math_single', 'math_round', 'math_modulo', 'math_constrain', 'math_random_int', 'math_number_property', 'math_on_list'].map(block)},
    {kind: 'category', name: t('blk.cat.text'), categorystyle: 'text_category', contents: ['text', 'text_join', 'text_length', 'text_isEmpty', 'text_indexOf', 'text_charAt', 'text_getSubstring', 'text_changeCase', 'text_trim'].map(block)},
    {kind: 'category', name: t('blk.cat.lists'), categorystyle: 'list_category', contents: ['lists_create_with', 'lists_repeat', 'lists_length', 'lists_isEmpty', 'lists_indexOf', 'lists_getIndex', 'lists_setIndex', 'lists_getSublist', 'lists_sort'].map(block)},
    {kind: 'category', name: t('blk.cat.vars'), categorystyle: 'variable_category', custom: 'VARIABLE'},
    {kind: 'category', name: t('blk.cat.functions'), categorystyle: 'procedure_category', custom: 'PROCEDURE'},
    {kind: 'category', name: t('blk.cat.library'), colour: '20', custom: 'QG_LIBRARY'}, // K5 (public/editor/library.js)
  ]};
}

/** Steps of a quest for the dropdowns: [[«№ · title», id]…] */
export function stepChoices(quest) {
  return (quest?.nodes || []).filter(n => n.type !== 'gather').map(n => [`${n.title || n.text?.slice(0, 30) || n.id} (${n.id})`, n.id]);
}
/** Things a block can point at: the instances (a class lies nowhere — it is a kind of thing). */
export function itemChoices(quest) {
  const items = quest?.items || [];
  return items.filter(it => it.of).map(it => { const c = items.find(x => x.id === it.of) || {};
    return [`${it.icon || c.icon || '📦'} ${it.title || c.title || it.id}`, it.id]; });
}
/** Item classes for «создать копию» (spawn) and «все вещи класса». */
export function classChoices(quest) {
  return (quest?.items || []).filter(it => !it.of).map(it => [`${it.icon || '📦'} ${it.title || it.id}`, it.id]);
}
export function hudChoices(quest) {
  return (quest?.hud || []).map(x => [`${x.icon ? `${x.icon} ` : ''}${x.title || x.id} (${x.id})`, x.id]);
}
export function actChoices(quest) {
  return (quest?.activities || []).map(a => [`${a.title || a.id} (${a.id})`, a.id]);
}
export function charChoices(quest) {
  return (quest?.characters || []).map(c => [`${c.icon || '🧑'} ${c.title || c.id}`, c.id]);
}
export function zoneChoices(quest) {
  return (quest?.zones || []).map(z => [`${z.title || z.id} (${z.id})`, z.id]);
}
export function varChoices(quest) {
  return (quest?.vars || []).map(v => [v.id, v.id]);
}

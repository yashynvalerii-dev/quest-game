// Game blocks of the scenario editor (docs/SCENARIO_LANGUAGE.md): one block = one command of the game API
// (public/engine/script.js), so blocks → JavaScript is plain and code → blocks later is simple. Blockly's own
// blocks (logic, loops, maths, text, lists, functions) come with Blockly. Texts: public/locales/ru.js ('blk.*').
import {t} from '../i18n.js';
import {SOUNDS} from '../engine/sounds.js';
import {SCRIPT_ACTIONS, SCRIPT_EVENTS} from '../engine/script.js';
import {MINIGAMES, MINIGAME_RESULTS} from '../engine/minigames.js';
import {BASEMAPS} from '../map/basemaps.js';
import {HINT_TABS, HINT_STYLES} from '../player/hints.js';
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
  qg_on_hand: {api: 'onHand', item: true}, // D-079: took a thing in hand / put it away (the handler gets it, or null)
  qg_on_answer: {api: 'onAnswer', ask: true}, // «вопрос игроку с вариантами»: the handler gets the answer
  qg_on_enter: {api: 'onEnter', zone: true},  // K3
  qg_on_exit: {api: 'onExit', zone: true},
  qg_on_item_in: {api: 'onItemEnter', zone: true},  // D-041: a zone is a trigger for things too
  qg_on_item_out: {api: 'onItemExit', zone: true},
  qg_on_timer: {api: 'onTimer', timer: true},
  qg_on_command: {api: 'onCommand', command: true}, // K4: onCommand(obj, cmd, function (target) {…})
  qg_on_close: {api: 'onClose', popup: true},       // «сообщение на экране» closed by the player
  qg_on_dialog_end: {api: 'onDialogEnd', char: true}, // an Ink talk with a character ended
  qg_on_ping: {api: 'onPing', ping: true},
  qg_on_signal: {api: 'onSignal', signal: true}, // П3: «когда пришёл сигнал [имя]»; the data — «данные сигнала» // stage 5a: a team ping arrived (the handler's step = who)
  qg_on_act_start: {api: 'onActivityStart', act: true}, // Free Play 2б: an activity started
  qg_on_act_end: {api: 'onActivityEnd', act: true, result: true}, // …ended: any / done / failed
  qg_on_minigame_end: {api: 'onMinigameEnd', mini: true}, // D-024: a mini-game ended: any / solved / gave up / closed
});

const ANY = '*';
const COLOR = {event: 30, action: 160, data: 290, item: 45, zone: 200, char: 330, act: 260, hud: 180, fog: 240, table: 300};

/**
 * Register the game blocks and their JavaScript. ctx: {steps() → [[label, id]…], vars() → [[label, id]…]}
 * — the quest's steps and game variables for the dropdowns (read when a dropdown opens).
 */
export function defineGameBlocks(Blockly, js, ctx) {
  // the game's own names (get, log, onStart…) are reserved: a variable or a function of the scenarist named so gets
  // «get2» from Blockly instead of hiding the game's function (the standard Blockly way)
  js.addReservedWords?.([...SCRIPT_ACTIONS, ...Object.keys(SCRIPT_EVENTS), 'signal', 'onSignal', 'pure'].join(','));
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
  // «когда игрок получил предмет»: one thing or any thing of a class (D-040) — the engine hears a copy on its class
  const itemOrClassOptions = () => { const l = [...(ctx.items?.() || []), ...(ctx.classes?.() || []).map(([label, id]) => [t('blk.class-any', label), id])]; return l.length ? l : [[t('blk.no-items'), '']]; };
  const objOptions = () => { const l = [...(ctx.chars?.() || []), ...(ctx.items?.() || []), ...(ctx.classes?.() || []).map(([label, id]) => [t('blk.class-any', label), id]), ...(ctx.zones?.() || []).map(([label, id]) => [t('blk.zone-obj', label), id])]; return l.length ? l : [[t('blk.no-chars'), '']]; };
  const placeOptions = () => { const l = [...ctx.steps(), ...(ctx.zones?.() || [])]; return l.length ? l : [[t('blk.no-steps'), '']]; };
  const quote = s => JSON.stringify(String(s ?? ''));
  const body = (block, name = 'DO') => js.statementToCode(block, name);

  for (const [type, ev] of Object.entries(EVENT_BLOCKS)) {
    Blockly.Blocks[type] = {
      init() {
        this.appendDummyInput().appendField(t(`blk.${type}`));
        if (ev.step) this.appendDummyInput().appendField(new Blockly.FieldDropdown(stepOptions(true)), 'STEP');
        if (ev.item) this.appendDummyInput().appendField(new Blockly.FieldDropdown(itemOrClassOptions), 'ITEM');
        if (ev.ask) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.ask-name')), 'ASK');
        if (ev.zone) this.appendDummyInput().appendField(new Blockly.FieldDropdown(zoneOptions), 'ZONE');
        if (ev.timer) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.timer-name')), 'TIMER');
        if (ev.act) this.appendDummyInput().appendField(new Blockly.FieldDropdown(actOptions), 'ACT');
        if (ev.result) this.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.act.any'), ANY], [t('blk.act.done'), 'done'], [t('blk.act.failed'), 'failed']]), 'RESULT');
        if (ev.char) this.appendDummyInput().appendField(new Blockly.FieldDropdown(charOptions), 'CHAR');
        if (ev.ping) this.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.ping.any'), ANY], ...['here', 'danger', 'found', 'help'].map(k => [t(`play.ping.${k}`), k])]), 'PING');
        if (ev.signal) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.signal-name')), 'SIGNAL');
        if (ev.mini) this.appendDummyInput().appendField(new Blockly.FieldTextInput(t('blk.mini-name')), 'MINI')
          .appendField(new Blockly.FieldDropdown([[t('blk.act.any'), ANY], ...MINIGAME_RESULTS.map(r => [t(`blk.mini.${r}`), r])]), 'RESULT');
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
      if (ev.mini) {
        const r = block.getFieldValue('RESULT');
        const inner = r && r !== ANY ? `  if (step === ${quote(r)}) {\n${body(block).replace(/^/gm, '  ')}  }\n` : body(block);
        return `onMinigameEnd(${quote(block.getFieldValue('MINI'))}, function (step) {\n${inner}});\n`;
      }
      if (ev.command) return `onCommand(${quote(block.getFieldValue('OBJ'))}, ${quote(block.getFieldValue('CMD'))}, function (step, obj) {\n${body(block)}});\n`;
      const key = ev.step ? 'STEP' : ev.item ? 'ITEM' : ev.ask ? 'ASK' : ev.zone ? 'ZONE' : ev.timer ? 'TIMER' : ev.popup ? 'POPUP' : ev.char ? 'CHAR' : ev.ping ? 'PING' : ev.signal ? 'SIGNAL' : null;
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
  // «всё — значения» (owner 2026-12-06: «программировать как привычно программисту»): an id — a zone, a character, a class,
  // a property's name… — is a value input with a default choice (a shadow picker). It looks as before, and a variable,
  // a list element or a function's parameter fits in. Standard Blockly (shadow blocks).
  const slotCode = (b, name) => js.valueToCode(b, name, js.ORDER_NONE ?? 99) || "''";
  const pickers = {zone: zoneOptions, char: charOptions, act: actOptions, cls: () => classOptions(), goal: () => goalOptions(), where: () => whereOptions(),
    place: placeOptions, step: () => stepOptions(false)(), obj: () => objOptions(), fog: () => fogPlaces(), ind: hudOptions,
    // П2: any object that has properties — a thing, a zone, a character, an activity
    thing: () => [...(ctx.items?.() || []), ...(ctx.zones?.() || []), ...(ctx.chars?.() || []), ...(ctx.acts?.() || [])],
    // D-055: what can invite the player — a zone or a character
    inv: () => [...(ctx.zones?.() || []), ...(ctx.chars?.() || [])]};
  for (const [kind, opts] of Object.entries(pickers)) {
    Blockly.Blocks[`qg_pick_${kind}`] = {init() { this.appendDummyInput().appendField(new Blockly.FieldDropdown(() => { const o = opts(); return o.length ? o : [['—', '']]; }), 'V');
      this.setOutput(true, 'String'); this.setColour(COLOR.data); this.setTooltip(t('blk.pick.tip')); }};
    js.forBlock[`qg_pick_${kind}`] = b => [quote(b.getFieldValue('V')), js.ORDER_ATOMIC ?? 0];
  }

  action('qg_say', b => b.appendValueInput('TEXT').appendField(t('blk.qg_say')),
    b => `say(${value(b, 'TEXT', "''")});\n`);
  // «Сообщение на экране» (scenario department 2026-12-02): one block, the mode is a choice — until OK or N seconds;
  // a title (optional) and «в дневник». The plain «сообщение» (qg_say) stays the diary-only message.
  action('qg_popup', b => {
    b.appendValueInput('POPUP').appendField(t('blk.qg_popup'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.qg_popup.ok'), 'ok'], [t('blk.qg_popup.timed'), 'timed']]), 'MODE')
      .appendField(new Blockly.FieldNumber(5, 1, 3600, 1), 'SEC').appendField(t('blk.seconds'));
    b.appendValueInput('TEXT').appendField(t('blk.qg_popup.text'));
    b.appendValueInput('TITLE').appendField(t('blk.qg_popup.title'));
    b.appendDummyInput().appendField(new Blockly.FieldCheckbox('TRUE'), 'DIARY').appendField(t('blk.qg_popup.diary'));
  }, b => {
    const title = js.valueToCode(b, 'TITLE', js.ORDER_NONE ?? 99);
    const opts = [b.getFieldValue('MODE') === 'timed' ? `seconds: ${Number(b.getFieldValue('SEC')) || 5}` : null,
      title ? `title: ${title}` : null, b.getFieldValue('DIARY') === 'FALSE' ? 'diary: false' : null].filter(Boolean);
    return `popup(${slotCode(b, 'POPUP')}, ${value(b, 'TEXT', "''")}${opts.length ? `, {${opts.join(', ')}}` : ''});\n`;
  });
  action('qg_end_game', b => b.appendValueInput('TEXT').appendField(t('blk.qg_end_game')), b => `endGame(${value(b, 'TEXT', "''")});\n`);
  action('qg_close_popup', b => b.appendValueInput('POPUP').appendField(t('blk.qg_close_popup')),
    b => `closePopup(${slotCode(b, 'POPUP')});\n`);
  action('qg_points', b => b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_points')),
    b => `points(${value(b, 'N', '0')});\n`);
  action('qg_open', b => b.appendValueInput('STEP').appendField(t('blk.qg_open')),
    b => `open(${slotCode(b, 'STEP')});\n`);
  action('qg_complete_task', b => b.appendValueInput('STEP').appendField(t('blk.qg_complete_task')),
    b => `completeTask(${slotCode(b, 'STEP')});\n`);
  // «прогресс задания» (D-043): a named objective counter in the quest log card — WoW's «Металлолом 2/3»
  action('qg_set_progress', b => {
    b.appendValueInput('STEP').appendField(t('blk.qg_set_progress'));
    b.appendValueInput('LABEL').appendField(t('blk.qg_set_progress.label'));
    b.appendValueInput('N').appendField('=');
    b.appendValueInput('OF').appendField(t('blk.qg_set_progress.of'));
    b.setInputsInline(true);
  }, b => `setProgress(${slotCode(b, 'STEP')}, ${slotCode(b, 'LABEL')}, ${value(b, 'N', '0')}, ${value(b, 'OF', '1')});\n`);
  // «результат шага» (scenarist 2026-12-17): the story's mark in the checklist, apart from done / failed
  action('qg_set_step_result', b => {
    b.appendValueInput('STEP').appendField(t('blk.qg_set_step_result'));
    b.appendValueInput('ICON').appendField(t('blk.qg_set_step_result.icon'));
    b.appendValueInput('TEXT').appendField(t('blk.qg_set_step_result.text'));
    b.setInputsInline(true);
  }, b => `setStepResult(${slotCode(b, 'STEP')}, ${value(b, 'ICON', '""')}, ${value(b, 'TEXT', '""')});\n`);
  // «текст задания» (scenarist 2026-12-17): the instruction of an open task follows the situation — quest objective updates
  action('qg_set_task_text', b => {
    b.appendValueInput('STEP').appendField(t('blk.qg_set_task_text'));
    b.appendValueInput('TEXT').appendField(t('blk.qg_set_task_text.text'));
    b.setInputsInline(true);
  }, b => `setTaskText(${slotCode(b, 'STEP')}, ${value(b, 'TEXT', '""')});\n`);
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
    b.appendValueInput('ASK').appendField(t('blk.qg_ask'));
    b.appendValueInput('TEXT').appendField(t('blk.qg_ask.text'));
    b.appendValueInput('OPTIONS').setCheck('Array').appendField(t('blk.qg_ask.options'));
    b.appendValueInput('VALUES').setCheck('Array').appendField(t('blk.qg_ask.values'));
  }, b => {
    const values = js.valueToCode(b, 'VALUES', js.ORDER_NONE ?? 99);
    return `ask(${slotCode(b, 'ASK')}, ${value(b, 'TEXT', "''")}, ${value(b, 'OPTIONS', '[]')}${values ? `, ${values}` : ''});\n`;
  });
  action('qg_unask', b => b.appendValueInput('ASK').appendField(t('blk.qg_unask')),
    b => `unask(${slotCode(b, 'ASK')});\n`);
  // K3 — zones and time (Wherigo Zone / ZTimer): a timer rings once after N seconds; zones are drawn in the studio.
  action('qg_timer', b => { b.appendValueInput('TIMER').appendField(t('blk.qg_timer'));
    b.appendValueInput('SEC').setCheck('Number').appendField(t('blk.qg_timer.after')); b.appendDummyInput().appendField(t('blk.seconds')); b.setInputsInline(true); },
  b => `timer(${slotCode(b, 'TIMER')}, ${value(b, 'SEC', '60')});\n`);
  action('qg_stop_timer', b => b.appendValueInput('TIMER').appendField(t('blk.qg_stop_timer')),
    b => `stopTimer(${slotCode(b, 'TIMER')});\n`);
  reporter('qg_time_left', b => b.appendValueInput('TIMER').appendField(t('blk.qg_time_left')), 'Number',
    b => [`timeLeft(${slotCode(b, 'TIMER')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  // «задание открыто?» (D-040): the guard of «засчитать задание» — as Skyrim's IsObjectiveDisplayed; only reads
  reporter('qg_task_open', b => b.appendValueInput('STEP').appendField(t('blk.qg_task_open')), 'Boolean',
    b => [`taskOpen(${slotCode(b, 'STEP')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_in_zone', b => b.appendValueInput('ZONE').appendField(t('blk.qg_in_zone')), 'Boolean',
    b => [`inZone(${slotCode(b, 'ZONE')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_now', b => b.appendDummyInput().appendField(t('blk.qg_now')), 'Number', () => ['now()', js.ORDER_FUNCTION_CALL ?? 2]);
  // «уровни» on one ground (owner 2026-12-06): switch a zone off / on, show / hide it on the player's map
  for (const [type, api] of [['qg_zone_on', 'enableZone'], ['qg_zone_off', 'disableZone'], ['qg_zone_show', 'showZone'], ['qg_zone_hide', 'hideZone']]) {
    action(type, b => b.appendValueInput('ZONE').appendField(t(`blk.${type}`)),
      b => `${api}(${slotCode(b, 'ZONE')});\n`);
  }
  // owner 2026-12-14: the zone's name for the player («Тайник «Кварц»» instead of «Зона 15»)
  action('qg_zone_title', b => { b.appendValueInput('ZONE').appendField(t('blk.qg_zone_title')); b.appendValueInput('TEXT').appendField(t('blk.qg_zone_title.as')); b.setInputsInline(true); },
    b => `zoneTitle(${slotCode(b, 'ZONE')}, ${value(b, 'TEXT', "''")});\n`);
  // D-055: «звать игрока» on / off — the badge on «Сейчас» and the tappable map spot of a zone or a character
  action('qg_invite_on', b => b.appendValueInput('OBJ').appendField(t('blk.qg_invite_on')), b => `enableInvite(${slotCode(b, 'OBJ')});\n`);
  action('qg_invite_off', b => b.appendValueInput('OBJ').appendField(t('blk.qg_invite_off')), b => `disableInvite(${slotCode(b, 'OBJ')});\n`);
  // a zone as an object (D-049): its story state and its lock — they stay when the player walks out
  const ZSTATE = () => [[t('blk.zstate.new'), 'new'], [t('blk.zstate.active'), 'active'], [t('blk.zstate.done'), 'done']];
  action('qg_zone_state_set', b => { b.appendValueInput('ZONE').appendField(t('blk.qg_zone_state_set'));
    b.appendDummyInput().appendField('=').appendField(new Blockly.FieldDropdown(ZSTATE), 'STATE'); b.setInputsInline(true); },
  b => `setZoneState(${slotCode(b, 'ZONE')}, ${quote(b.getFieldValue('STATE'))});\n`);
  reporter('qg_zone_state_is', b => { b.appendValueInput('ZONE').appendField(t('blk.qg_zone_state_is'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown(ZSTATE), 'STATE'); b.setInputsInline(true); }, 'Boolean',
  b => [`zoneState(${slotCode(b, 'ZONE')}) === ${quote(b.getFieldValue('STATE'))}`, js.ORDER_EQUALITY ?? 9]);
  action('qg_zone_lock', b => b.appendValueInput('ZONE').appendField(t('blk.qg_zone_lock')), b => `lockZone(${slotCode(b, 'ZONE')});\n`);
  action('qg_zone_unlock', b => b.appendValueInput('ZONE').appendField(t('blk.qg_zone_unlock')), b => `unlockZone(${slotCode(b, 'ZONE')});\n`);
  reporter('qg_zone_locked', b => b.appendValueInput('ZONE').appendField(t('blk.qg_zone_locked')), 'Boolean',
    b => [`zoneLocked(${slotCode(b, 'ZONE')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  // Туман войны (stage 3)
  const fogPlaces = () => [[t('blk.fog.player'), 'player'], ...placeOptions().filter(([, v]) => v), ...(ctx.chars?.() || [])];
  action('qg_fog_on', b => b.appendDummyInput().appendField(t('blk.qg_fog_on')), () => 'fogOn();\n');
  action('qg_fog_off', b => b.appendDummyInput().appendField(t('blk.qg_fog_off')), () => 'fogOff();\n');
  action('qg_fog_reveal', b => b.appendValueInput('PLACE').appendField(t('blk.qg_fog_reveal')),
    b => `fogReveal(${slotCode(b, 'PLACE')});\n`);
  reporter('qg_fog_known', b => { b.appendValueInput('PLACE').appendField(t('blk.qg_fog_known'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.fog.explored'), 'explored'], [t('blk.fog.seen'), 'seen'], [t('blk.fog.inferred'), 'inferred'], [t('blk.fog.unknown'), 'unknown']]), 'RANK'); b.setInputsInline(true); }, 'Boolean',
  b => [`fogKnown(${slotCode(b, 'PLACE')}) === ${quote(b.getFieldValue('RANK'))}`, js.ORDER_EQUALITY ?? 9]);
  // D-065: the scenario restricts the player's map for a while (a radar jammer, a mission without a map, «find the map»)
  action('qg_map_off', b => b.appendValueInput('TEXT').appendField(t('blk.qg_map_off')), b => `mapOff(${slotCode(b, 'TEXT')});\n`);
  action('qg_map_on', b => b.appendDummyInput().appendField(t('blk.qg_map_on')), () => 'mapOn();\n');
  action('qg_map_basemap', b => b.appendDummyInput().appendField(t('blk.qg_map_basemap'))
    .appendField(new Blockly.FieldDropdown(BASEMAPS.map(id => [t(`pmap.base.${id}`), id])), 'BASE'), b => `mapBasemaps([${quote(b.getFieldValue('BASE'))}]);\n`);
  action('qg_map_basemaps_all', b => b.appendDummyInput().appendField(t('blk.qg_map_basemaps_all')), () => 'mapBasemaps(null);\n');
  action('qg_trail_off', b => b.appendDummyInput().appendField(t('blk.qg_trail_off')), () => 'trailOff();\n');
  action('qg_trail_on', b => b.appendDummyInput().appendField(t('blk.qg_trail_on')), () => 'trailOn();\n');
  // D-067: a dot on a player's tab until he opens it — «look here» (the player switches himself)
  action('qg_tab_hint', b => b.appendDummyInput().appendField(t('blk.qg_tab_hint'))
    .appendField(new Blockly.FieldDropdown(HINT_TABS.map(k => [t(`play.tab.${k}`), k])), 'TAB')
    .appendField(new Blockly.FieldDropdown(HINT_STYLES.map(k => [t(`blk.hint.${k}`), k])), 'STYLE'),
  b => b.getFieldValue('STYLE') === 'normal' ? `tabHint(${quote(b.getFieldValue('TAB'))});\n` : `tabHint(${quote(b.getFieldValue('TAB'))}, ${quote(b.getFieldValue('STYLE'))});\n`);
  for (const [type, api] of [['qg_map_button_off', 'mapButtonOff'], ['qg_map_button_on', 'mapButtonOn']]) {
    action(type, b => b.appendDummyInput().appendField(t(`blk.${type}`))
      .appendField(new Blockly.FieldDropdown(['me', 'fit', 'zoom', 'scale', 'edge'].map(k => [t(`pmap.btn.${k}`), k])), 'BTN'), b => `${api}(${quote(b.getFieldValue('BTN'))});\n`);
  }
  for (const type of ['qg_fog_on', 'qg_fog_off', 'qg_fog_reveal', 'qg_fog_known', 'qg_map_off', 'qg_map_on', 'qg_map_basemap', 'qg_map_basemaps_all',
    'qg_trail_off', 'qg_trail_on', 'qg_tab_hint', 'qg_map_button_off', 'qg_map_button_on']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.fog); };
  }
  for (const type of ['qg_timer', 'qg_stop_timer', 'qg_time_left', 'qg_in_zone', 'qg_now', 'qg_zone_on', 'qg_zone_off', 'qg_zone_show', 'qg_zone_hide',
    'qg_zone_state_set', 'qg_zone_state_is', 'qg_zone_lock', 'qg_zone_unlock', 'qg_zone_locked', 'qg_zone_title']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.zone); };
  }
  // K4 — characters and commands (Wherigo Character / Commands)
  const charBlock = (type, build, gen, isReporter = false, out = null) => {
    (isReporter ? (tp, b, g) => reporter(tp, b, out, g) : action)(type, build, gen);
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.char); };
  };
  charBlock('qg_show', b => b.appendValueInput('CHAR').appendField(t('blk.qg_show')),
    b => `show(${slotCode(b, 'CHAR')});\n`);
  charBlock('qg_talk', b => b.appendValueInput('CHAR').appendField(t('blk.qg_talk')),
    b => `talk(${slotCode(b, 'CHAR')});\n`);
  charBlock('qg_hide', b => b.appendValueInput('CHAR').appendField(t('blk.qg_hide')),
    b => `hide(${slotCode(b, 'CHAR')});\n`);
  charBlock('qg_move_to', b => { b.appendValueInput('CHAR').appendField(t('blk.qg_move_to')); b.appendValueInput('WHERE').appendField(t('blk.qg_move_to.where')); b.setInputsInline(true); },
  b => `moveTo(${slotCode(b, 'CHAR')}, ${slotCode(b, 'WHERE')});\n`);
  charBlock('qg_enable_cmd', b => { b.appendValueInput('CMD').appendField(t('blk.qg_enable_cmd')); b.appendValueInput('OBJ').appendField(t('blk.at')); b.setInputsInline(true); },
  b => `enableCommand(${slotCode(b, 'OBJ')}, ${slotCode(b, 'CMD')});\n`);
  charBlock('qg_disable_cmd', b => { b.appendValueInput('CMD').appendField(t('blk.qg_disable_cmd')); b.appendValueInput('OBJ').appendField(t('blk.at')); b.setInputsInline(true); },
  b => `disableCommand(${slotCode(b, 'OBJ')}, ${slotCode(b, 'CMD')});\n`);
  // D-078: one block, three states — available / unavailable with a reason (grey, the reason next to it) / hidden
  charBlock('qg_set_cmd', b => { b.appendValueInput('CMD').appendField(t('blk.qg_set_cmd')); b.appendValueInput('OBJ').appendField(t('blk.at'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown(['on', 'off', 'hidden'].map(k => [t(`blk.qg_set_cmd.${k}`), k])), 'STATE');
    b.appendValueInput('WHY').appendField(t('blk.qg_set_cmd.why')); b.setInputsInline(true); },
  b => {
    const s = b.getFieldValue('STATE'), why = js.valueToCode(b, 'WHY', js.ORDER_NONE ?? 99);
    const opts = s === 'on' ? '{enabled: true}' : s === 'hidden' ? '{hidden: true}' : `{enabled: false${why ? `, reason: ${why}` : ''}}`;
    return `setCommand(${slotCode(b, 'OBJ')}, ${slotCode(b, 'CMD')}, ${opts});\n`;
  });
  charBlock('qg_is_near', b => b.appendValueInput('OBJ').appendField(t('blk.qg_is_near')),
    b => [`isNear(${slotCode(b, 'OBJ')})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Boolean');
  charBlock('qg_target', b => b.appendDummyInput().appendField(t('blk.qg_target')), () => ['step', js.ORDER_ATOMIC ?? 0], true, null);
  charBlock('qg_command_obj', b => b.appendDummyInput().appendField(t('blk.qg_command_obj')), () => ['obj', js.ORDER_ATOMIC ?? 0], true, null);
  reporter('qg_answer', b => b.appendDummyInput().appendField(t('blk.qg_answer')), null, () => ['step', js.ORDER_ATOMIC ?? 0]);

  // Free Play 2б — activities: start / finish / fail one, ask how it stands
  const actBlock = (type, build, gen, isReporter = false, out = null) => {
    (isReporter ? (tp, b, g) => reporter(tp, b, out, g) : action)(type, build, gen);
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.act); };
  };
  for (const [type, api] of [['qg_act_start', 'startActivity'], ['qg_act_finish', 'finishActivity'], ['qg_act_fail', 'failActivity']]) {
    actBlock(type, b => b.appendValueInput('ACT').appendField(t(`blk.${type}`)),
      b => `${api}(${slotCode(b, 'ACT')});\n`);
  }
  actBlock('qg_act_is', b => { b.appendValueInput('ACT').appendField(t('blk.qg_act_is'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.act.running'), 'running'], [t('blk.act.done'), 'done'], [t('blk.act.failed'), 'failed'], [t('blk.act.idle'), 'idle']]), 'STATE'); b.setInputsInline(true); },
  b => [`activityState(${slotCode(b, 'ACT')}) === ${quote(b.getFieldValue('STATE'))}`, js.ORDER_EQUALITY ?? 9], true, 'Boolean');
  actBlock('qg_act_points', b => { b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_act_points'));
    b.appendValueInput('ACT').appendField(t('blk.qg_act_points.to')); b.setInputsInline(true); },
  b => `points(${value(b, 'N', '0')}, ${slotCode(b, 'ACT')});\n`);
  actBlock('qg_act_score', b => b.appendValueInput('ACT').appendField(t('blk.qg_act_score')),
    b => [`activityPoints(${slotCode(b, 'ACT')})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Number');
  actBlock('qg_act_time', b => b.appendValueInput('ACT').appendField(t('blk.qg_act_time')),
    b => [`activityTime(${slotCode(b, 'ACT')})`, js.ORDER_FUNCTION_CALL ?? 2], true, 'Number');
  for (const type of ['qg_on_act_start', 'qg_on_act_end']) {
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.act); };
  }

  // Free Play stage 4 — «Панель игрока»: values come by themselves; blocks show / hide, colour, maximum
  const hudBlock = (type, build, gen) => { action(type, build, gen); const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.hud); }; };
  hudBlock('qg_hud_show', b => b.appendValueInput('IND').appendField(t('blk.qg_hud_show')),
    b => `showIndicator(${slotCode(b, 'IND')});\n`);
  hudBlock('qg_hud_hide', b => b.appendValueInput('IND').appendField(t('blk.qg_hud_hide')),
    b => `hideIndicator(${slotCode(b, 'IND')});\n`);
  hudBlock('qg_hud_color', b => { b.appendValueInput('IND').appendField(t('blk.qg_hud_color')); b.setInputsInline(true); b.appendDummyInput()
    .appendField(new Blockly.FieldDropdown([[t('blk.color.red'), '#e03131'], [t('blk.color.yellow'), '#f2b544'], [t('blk.color.green'), '#2f9e44'], [t('blk.color.blue'), '#1c7ed6'], [t('blk.color.violet'), '#7048e8'], [t('blk.color.grey'), '#868e96']]), 'COLOR'); },
  b => `indicatorColor(${slotCode(b, 'IND')}, ${quote(b.getFieldValue('COLOR'))});\n`);
  hudBlock('qg_hud_max', b => { b.appendValueInput('IND').appendField(t('blk.qg_hud_max')); b.appendValueInput('N').setCheck('Number').appendField('='); b.setInputsInline(true); },
    b => `indicatorMax(${slotCode(b, 'IND')}, ${value(b, 'N', '100')});\n`);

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
    b.appendValueInput('STEP').appendField(t('blk.qg_place.at')); b.setInputsInline(true); },
  b => `place(${item(b)}, ${slotCode(b, 'STEP')});\n`);
  action('qg_set_prop', b => { b.appendValueInput('PROP').appendField(t('blk.qg_set_prop'));
    b.appendValueInput('ITEM').appendField(t('blk.of-obj')); b.appendValueInput('VALUE').appendField('='); b.setInputsInline(true); },
  b => `setProp(${item(b)}, ${slotCode(b, 'PROP')}, ${value(b, 'VALUE', 'null')});\n`);
  reporter('qg_has', b => b.appendValueInput('ITEM').appendField(t('blk.qg_has')), 'Boolean', b => [`has(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  // D-079: «в руке» — this thing or a thing of this class is in the player's hand
  reporter('qg_in_hand', b => b.appendValueInput('ITEM').appendField(t('blk.qg_in_hand')), 'Boolean', b => [`inHand(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_prop', b => { b.appendValueInput('PROP').appendField(t('blk.qg_prop'));
    b.appendValueInput('ITEM').appendField(t('blk.of-obj')); b.setInputsInline(true); }, null,
  b => [`prop(${item(b)}, ${slotCode(b, 'PROP')})`, js.ORDER_FUNCTION_CALL ?? 2]);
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
  reporter('qg_count_of', b => b.appendValueInput('CLS').appendField(t('blk.qg_count_of')),
    'Number', b => [`countOf(${slotCode(b, 'CLS')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  const takeOfBuild = b => { b.appendValueInput('N').setCheck('Number').appendField(t('blk.qg_take_of'));
    b.appendValueInput('CLS').appendField(t('blk.qg_take_of.of')); b.setInputsInline(true); };
  const takeOfCode = b => `takeOf(${slotCode(b, 'CLS')}, ${value(b, 'N', '1')})`;
  reporter('qg_take_of', takeOfBuild, 'Boolean', b => [takeOfCode(b), js.ORDER_FUNCTION_CALL ?? 2]);
  action('qg_take_of_do', takeOfBuild, b => `${takeOfCode(b)};\n`);
  // navigation to a goal (owner 2026-12-06): one block per use — the arrow / «горячо-холодно» / detector, a marker
  const goalOptions = () => { const l = [...(ctx.zones?.() || []), ...(ctx.chars?.() || []), ...(ctx.items?.() || []), ...ctx.steps()]; return l.length ? l : [[t('blk.no-zones'), '']]; };
  action('qg_navigate', b => { b.appendValueInput('GOAL').appendField(t('blk.qg_navigate'));
    b.appendDummyInput().appendField(new Blockly.FieldDropdown([[t('blk.nav.arrow'), 'arrow'], [t('blk.nav.hotcold'), 'hotcold'], [t('blk.nav.detector'), 'detector']]), 'MODE');
    b.appendDummyInput().appendField(t('blk.nav.marker')).appendField(new Blockly.FieldDropdown([[t('blk.nav.marker.none'), 'none'], [t('blk.nav.marker.exact'), 'exact'], [t('blk.nav.marker.area'), 'area']]), 'MARKER');
    b.setInputsInline(true); },
  b => `navigate(${slotCode(b, 'GOAL')}, ${quote(b.getFieldValue('MODE'))}, ${quote(b.getFieldValue('MARKER'))});\n`);
  action('qg_nav_off', b => b.appendDummyInput().appendField(t('blk.qg_nav_off')), () => 'navOff();\n');
  reporter('qg_distance', b => b.appendValueInput('GOAL').appendField(t('blk.qg_distance')),
    'Number', b => [`distanceTo(${slotCode(b, 'GOAL')})`, js.ORDER_FUNCTION_CALL ?? 2]);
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
  const spawnBuild = b => { b.appendValueInput('TPL').appendField(t('blk.qg_spawn')); b.appendValueInput('WHERE').appendField(t('blk.qg_spawn.where')); b.setInputsInline(true); };
  const spawnCode = b => `spawn(${slotCode(b, 'TPL')}, ${slotCode(b, 'WHERE')})`;
  reporter('qg_spawn', spawnBuild, 'String', b => [spawnCode(b), js.ORDER_FUNCTION_CALL ?? 2]);
  action('qg_spawn_do', spawnBuild, b => `${spawnCode(b)};\n`);
  action('qg_destroy', b => b.appendValueInput('ITEM').appendField(t('blk.qg_destroy')), b => `destroy(${item(b)});\n`);
  reporter('qg_template_of', b => b.appendValueInput('ITEM').appendField(t('blk.qg_template_of')), 'String', b => [`templateOf(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  // П2 — tables «ключ → значение» (a dictionary, as DataTable in Unreal): prices, loot tables, recipes; kept in a variable
  const tbl = (type, build, gen, out) => { if (out === undefined) action(type, build, gen); else reporter(type, build, out, gen);
    const init = Blockly.Blocks[type].init; Blockly.Blocks[type].init = function () { init.call(this); this.setColour(COLOR.table); }; };
  const K = b => value(b, 'KEY', "''");
  tbl('qg_table_new', b => b.appendDummyInput().appendField(t('blk.qg_table_new')), () => ['{}', js.ORDER_ATOMIC ?? 0], 'Object');
  tbl('qg_table_from', b => b.appendValueInput('PAIRS').setCheck('Array').appendField(t('blk.qg_table_from')), b => [`__qgPairs(${value(b, 'PAIRS', '[]')})`, js.ORDER_FUNCTION_CALL ?? 2], 'Object');
  tbl('qg_table_get', b => { b.appendValueInput('T').appendField(t('blk.qg_table_get')); b.appendValueInput('KEY').appendField(t('blk.qg_table_get.key')); b.setInputsInline(true); },
    b => [`__qgGet(${value(b, 'T', '{}')}, ${K(b)})`, js.ORDER_FUNCTION_CALL ?? 2], null);
  tbl('qg_table_set', b => { b.appendValueInput('T').appendField(t('blk.qg_table_set')); b.appendValueInput('KEY').appendField(t('blk.qg_table_set.key'));
    b.appendValueInput('VALUE').appendField('='); b.setInputsInline(true); }, b => `__qgSet(${value(b, 'T', 'null')}, ${K(b)}, ${value(b, 'VALUE', 'null')});\n`);
  tbl('qg_table_remove', b => { b.appendValueInput('T').appendField(t('blk.qg_table_remove')); b.appendValueInput('KEY').appendField(t('blk.qg_table_remove.key')); b.setInputsInline(true); },
    b => `__qgDel(${value(b, 'T', 'null')}, ${K(b)});\n`);
  tbl('qg_table_has', b => { b.appendValueInput('T').appendField(t('blk.qg_table_has')); b.appendValueInput('KEY').appendField(t('blk.qg_table_has.key')); b.setInputsInline(true); },
    b => [`Object.prototype.hasOwnProperty.call(${value(b, 'T', '{}')} || {}, String(${K(b)}))`, js.ORDER_FUNCTION_CALL ?? 2], 'Boolean');
  tbl('qg_table_keys', b => b.appendValueInput('T').appendField(t('blk.qg_table_keys')), b => [`Object.keys(${value(b, 'T', '{}')} || {})`, js.ORDER_FUNCTION_CALL ?? 2], 'Array');
  // who plays (owner 2026-12-07): the name typed at the entrance, the team
  reporter('qg_player_name', b => b.appendDummyInput().appendField(t('blk.qg_player_name')), 'String', () => ['playerName()', js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_player_team', b => b.appendDummyInput().appendField(t('blk.qg_player_team')), 'String', () => ['playerTeam()', js.ORDER_FUNCTION_CALL ?? 2]);
  // П3: send a signal with data; inside «когда пришёл сигнал» — its data
  action('qg_signal', b => { b.appendValueInput('NAME').appendField(t('blk.qg_signal')); b.appendValueInput('DATA').appendField(t('blk.qg_signal.data')); b.setInputsInline(true); },
    b => `signal(${value(b, 'NAME', "''")}${js.valueToCode(b, 'DATA', js.ORDER_NONE ?? 99) ? `, ${js.valueToCode(b, 'DATA', js.ORDER_NONE ?? 99)}` : ''});\n`);
  // mini-games (D-024): one at a time over the player's screen; the end — «когда мини-игра завершилась»
  action('qg_minigame', b => { b.appendValueInput('NAME').appendField(t('blk.qg_minigame'));
    b.appendDummyInput().appendField(t('blk.qg_minigame.kind')).appendField(new Blockly.FieldDropdown(() => [...(ctx.minis?.() || []), ...Object.keys(MINIGAMES).map(k => [t(`mini.${k}`), k])]), 'KIND')
      .appendField(t('blk.qg_minigame.params')).appendField(new Blockly.FieldTextInput(''), 'PARAMS');
    b.appendValueInput('LOOK').appendField(t('blk.qg_minigame.look'));
    b.setInputsInline(true); },
  b => { const look = js.valueToCode(b, 'LOOK', js.ORDER_NONE ?? 99);
    return `minigame(${value(b, 'NAME', "''")}, ${quote(b.getFieldValue('KIND'))}, ${quote(b.getFieldValue('PARAMS'))}${look ? `, ${look}` : ''});\n`; });
  // D-050 доп.: the look of one launch — any slot may hold a variable (a colour the player chose); empty slots stay as the card
  reporter('qg_minigame_look', b => {
    b.appendDummyInput().appendField(t('blk.qg_minigame_look'));
    for (const k of ['bg', 'wire', 'lit', 'title', 'rules']) b.appendValueInput(k.toUpperCase()).appendField(t(`blk.qg_minigame_look.${k}`));
    b.setInputsInline(false); }, 'Object', b => {
    const c = ['bg', 'wire', 'lit'].map(k => [k, js.valueToCode(b, k.toUpperCase(), js.ORDER_NONE ?? 99)]).filter(([, v]) => v);
    const parts = [...(c.length ? [`colours: {${c.map(([k, v]) => `${k}: ${v}`).join(', ')}}`] : []),
      ...['title', 'rules'].map(k => [k, js.valueToCode(b, k.toUpperCase(), js.ORDER_NONE ?? 99)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`)];
    return [`{${parts.join(', ')}}`, js.ORDER_ATOMIC ?? 0];
  });
  action('qg_stop_minigame', b => b.appendValueInput('NAME').appendField(t('blk.qg_stop_minigame')), b => `stopMinigame(${value(b, 'NAME', "''")});\n`);
  // the thing of «когда предмет попал в зону / покинул зону» (D-041) — the handler's argument
  reporter('qg_event_item', b => b.appendDummyInput().appendField(t('blk.qg_event_item')), 'String', () => ['step', js.ORDER_ATOMIC ?? 0]);
  reporter('qg_signal_data', b => b.appendDummyInput().appendField(t('blk.qg_signal_data')), null, () => ['step', js.ORDER_ATOMIC ?? 0]);
  // queries to the world and the journal (owner 2026-12-06, П1)
  reporter('qg_items_in', b => b.appendValueInput('WHERE').appendField(t('blk.qg_items_in')), 'Array', b => [`itemsIn(${slotCode(b, 'WHERE')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_items_of', b => b.appendValueInput('CLS').appendField(t('blk.qg_items_of')), 'Array', b => [`itemsOf(${slotCode(b, 'CLS')})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_prop_names', b => b.appendValueInput('ITEM').appendField(t('blk.qg_prop_names')), 'Array', b => [`propNames(${item(b)})`, js.ORDER_FUNCTION_CALL ?? 2]);
  reporter('qg_all', b => b.appendDummyInput().appendField(t('blk.qg_all')).appendField(new Blockly.FieldDropdown([[t('blk.all.zones'), 'zones'], [t('blk.all.chars'), 'characters']]), 'WHAT'),
    'Array', b => [`${b.getFieldValue('WHAT') === 'characters' ? 'characters' : 'zones'}()`, js.ORDER_FUNCTION_CALL ?? 2]);
  action('qg_log', b => b.appendValueInput('VALUE').appendField(t('blk.qg_log')), b => `log(${value(b, 'VALUE', "''")});\n`);
  action('qg_error', b => b.appendValueInput('TEXT').appendField(t('blk.qg_error')), b => `error(${value(b, 'TEXT', "''")});\n`);
  // «функция [price] — только чтение» (D-035, as Unreal's BlueprintPure): a standalone block, like an event — the
  // function may then stand in Ink text and answer labels; the game makes sure it changes nothing
  Blockly.Blocks.qg_pure = {
    init() {
      const fnOptions = function () {
        const ws = this.getSourceBlock?.()?.workspace;
        const names = ws && Blockly.Procedures?.allProcedures ? Blockly.Procedures.allProcedures(ws)[1].map(p => p[0]) : [];
        return names.length ? names.map(n => [n, n]) : [[t('blk.no-functions'), '']];
      };
      this.appendDummyInput().appendField(t('blk.qg_pure')).appendField(new Blockly.FieldDropdown(fnOptions), 'FN').appendField(t('blk.qg_pure.tail'));
      this.setColour(COLOR.event);
      this.setTooltip(t('blk.qg_pure.tip'));
    },
  };
  js.forBlock.qg_pure = b => { const n = b.getFieldValue('FN'); return n ? `pure(${quote(js.getProcedureName?.(n) ?? n)});\n` : ''; };
  for (const type of ['qg_item', 'qg_give', 'qg_take', 'qg_place', 'qg_set_prop', 'qg_has', 'qg_in_hand', 'qg_on_hand', 'qg_prop', 'qg_title', 'qg_backpack', 'qg_on_get', 'qg_on_lose',
    'qg_spawn', 'qg_spawn_do', 'qg_destroy', 'qg_template_of', 'qg_set_look', 'qg_look', 'qg_item_hidden', 'qg_count_of', 'qg_take_of', 'qg_take_of_do', 'qg_items_in', 'qg_items_of', 'qg_prop_names']) paint(type);
}

// the default choice in every id slot of the toolbox's blocks (owner 2026-12-06: ids are values)
const pick = kind => ({shadow: {type: `qg_pick_${kind}`}});
const textPick = key => ({shadow: {type: 'text', fields: {TEXT: key.startsWith('blk.') ? t(key) : key}}});
export const SLOTS = Object.freeze({
  qg_popup: {POPUP: textPick('blk.popup-name')}, qg_close_popup: {POPUP: textPick('blk.popup-name')}, qg_open: {STEP: pick('step')}, qg_complete_task: {STEP: pick('step')}, qg_task_open: {STEP: pick('step')}, qg_set_progress: {STEP: pick('step'), LABEL: textPick('blk.progress-label')}, qg_set_task_text: {STEP: pick('step')}, qg_set_step_result: {STEP: pick('step')},
  qg_ask: {ASK: textPick('blk.ask-name')}, qg_unask: {ASK: textPick('blk.ask-name')},
  qg_timer: {TIMER: textPick('blk.timer-name')}, qg_stop_timer: {TIMER: textPick('blk.timer-name')}, qg_time_left: {TIMER: textPick('blk.timer-name')},
  qg_in_zone: {ZONE: pick('zone')}, qg_zone_on: {ZONE: pick('zone')}, qg_zone_off: {ZONE: pick('zone')}, qg_zone_show: {ZONE: pick('zone')}, qg_zone_hide: {ZONE: pick('zone')},
  qg_invite_on: {OBJ: pick('inv')}, qg_invite_off: {OBJ: pick('inv')},
  qg_zone_state_set: {ZONE: pick('zone')}, qg_zone_state_is: {ZONE: pick('zone')}, qg_zone_lock: {ZONE: pick('zone')}, qg_zone_unlock: {ZONE: pick('zone')}, qg_zone_locked: {ZONE: pick('zone')},
  qg_fog_reveal: {PLACE: pick('fog')}, qg_fog_known: {PLACE: pick('fog')},
  qg_show: {CHAR: pick('char')}, qg_talk: {CHAR: pick('char')}, qg_hide: {CHAR: pick('char')}, qg_move_to: {CHAR: pick('char'), WHERE: pick('place')},
  qg_enable_cmd: {CMD: textPick('talk'), OBJ: pick('obj')}, qg_disable_cmd: {CMD: textPick('talk'), OBJ: pick('obj')}, qg_is_near: {OBJ: pick('obj')},
  qg_act_start: {ACT: pick('act')}, qg_act_finish: {ACT: pick('act')}, qg_act_fail: {ACT: pick('act')}, qg_act_is: {ACT: pick('act')},
  qg_act_points: {ACT: pick('act')}, qg_act_score: {ACT: pick('act')}, qg_act_time: {ACT: pick('act')},
  qg_hud_show: {IND: pick('ind')}, qg_hud_hide: {IND: pick('ind')}, qg_hud_color: {IND: pick('ind')}, qg_hud_max: {IND: pick('ind')},
  qg_place: {STEP: pick('place')}, qg_set_prop: {PROP: textPick('weight'), ITEM: pick('thing')}, qg_prop: {PROP: textPick('price'), ITEM: pick('thing')}, qg_prop_names: {ITEM: pick('thing')},
  qg_count_of: {CLS: pick('cls')}, qg_take_of: {CLS: pick('cls')}, qg_take_of_do: {CLS: pick('cls')},
  qg_navigate: {GOAL: pick('goal')}, qg_distance: {GOAL: pick('goal')},
  qg_spawn: {TPL: pick('cls'), WHERE: pick('where')}, qg_spawn_do: {TPL: pick('cls'), WHERE: pick('where')},
  qg_items_in: {WHERE: pick('where')}, qg_items_of: {CLS: pick('cls')},
});
/** Blocks saved before ids became values: their id fields → the same choice in the slot (a small kindness, no compat layer). */
export function migrateSlots(state) {
  const walk = b => {
    if (!b || typeof b !== 'object') return;
    const slots = SLOTS[b.type];
    if (slots && b.fields) {
      for (const [name, shadow] of Object.entries(slots)) {
        if (b.fields[name] === undefined || b.inputs?.[name]) continue;
        const type = shadow.shadow.type;
        (b.inputs ??= {})[name] = {shadow: {type, fields: type === 'text' ? {TEXT: b.fields[name]} : {V: b.fields[name]}}};
        delete b.fields[name];
      }
    }
    for (const input of Object.values(b.inputs || {})) { walk(input.block); walk(input.shadow); }
    walk(b.next?.block);
  };
  for (const b of state?.blocks?.blocks || []) walk(b);
  return state;
}
function withSlots(node) {
  if (Array.isArray(node)) return node.map(withSlots);
  if (!node || typeof node !== 'object') return node;
  const out = {...node};
  if (out.contents) out.contents = withSlots(out.contents);
  if (out.kind === 'block' && SLOTS[out.type]) out.inputs = {...SLOTS[out.type], ...(out.inputs || {})};
  return out;
}

/** The toolbox: game blocks first, then Blockly's standard categories. */
export function toolbox() {
  const block = type => ({kind: 'block', type});
  const shadowNum = n => ({shadow: {type: 'math_number', fields: {NUM: n}}});
  const shadowText = s => ({shadow: {type: 'text', fields: {TEXT: s}}});
  const withItem = (type, inputs = {}) => ({kind: 'block', type, inputs: {ITEM: {shadow: {type: 'qg_item'}}, ...inputs}});
  return withSlots({kind: 'categoryToolbox', contents: [
    {kind: 'category', name: t('blk.cat.events'), colour: String(COLOR.event), contents: Object.keys(EVENT_BLOCKS).map(block)},
    {kind: 'category', name: t('blk.cat.game'), colour: String(COLOR.action), contents: [
      {kind: 'block', type: 'qg_say', inputs: {TEXT: shadowText(t('blk.say-example'))}},
      {kind: 'block', type: 'qg_popup', inputs: {TEXT: shadowText(t('blk.say-example'))}}, block('qg_on_close'), block('qg_close_popup'), block('qg_sound'), block('qg_player_name'), block('qg_player_team'), {kind: 'block', type: 'qg_log', inputs: {VALUE: {shadow: {type: 'text', fields: {TEXT: 'проверка'}}}}}, {kind: 'block', type: 'qg_error', inputs: {TEXT: {shadow: {type: 'text', fields: {TEXT: 'нет цены'}}}}}, block('qg_pure'), block('qg_all'),
      {kind: 'block', type: 'qg_signal', inputs: {NAME: {shadow: {type: 'text', fields: {TEXT: t('blk.signal-name')}}}}}, block('qg_on_signal'), block('qg_signal_data'),
      {kind: 'block', type: 'qg_end_game', inputs: {TEXT: shadowText(t('play.ended'))}},
      {kind: 'block', type: 'qg_points', inputs: {N: shadowNum(10)}},
      block('qg_open'), block('qg_complete_task'), block('qg_task_open'),
      {kind: 'block', type: 'qg_set_progress', inputs: {N: shadowNum(0), OF: shadowNum(3)}},
      {kind: 'block', type: 'qg_set_task_text'},
      {kind: 'block', type: 'qg_set_step_result'},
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
    {kind: 'category', name: t('blk.cat.acts'), colour: String(COLOR.act), contents: [block('qg_pick_act'), 
      block('qg_act_start'), block('qg_act_finish'), block('qg_act_fail'), block('qg_act_is'),
      {kind: 'block', type: 'qg_act_points', inputs: {N: shadowNum(10)}}, block('qg_act_score'), block('qg_act_time'),
      block('qg_on_act_start'), block('qg_on_act_end'),
    ]},
    {kind: 'category', name: t('blk.cat.fog'), colour: String(COLOR.fog), contents: [
      block('qg_fog_on'), block('qg_fog_off'), block('qg_fog_reveal'), block('qg_fog_known'),
      {kind: 'block', type: 'qg_map_off', inputs: {TEXT: {shadow: {type: 'text', fields: {TEXT: t('pmap.off.default')}}}}}, block('qg_map_on'),
      block('qg_map_basemap'), block('qg_map_basemaps_all'), block('qg_trail_off'), block('qg_trail_on'), block('qg_tab_hint'), block('qg_map_button_off'), block('qg_map_button_on'),
    ]},
    {kind: 'category', name: t('blk.cat.hud'), colour: String(COLOR.hud), contents: [
      block('qg_hud_show'), block('qg_hud_hide'), block('qg_hud_color'), {kind: 'block', type: 'qg_hud_max', inputs: {N: shadowNum(100)}},
    ]},
    {kind: 'category', name: t('blk.cat.chars'), colour: String(COLOR.char), contents: [block('qg_pick_char'), 
      block('qg_on_command'), block('qg_set_cmd'), block('qg_target'), block('qg_command_obj'), block('qg_is_near'), block('qg_show'), block('qg_hide'), block('qg_move_to'), block('qg_talk'), block('qg_on_dialog_end'),
      block('qg_enable_cmd'), block('qg_disable_cmd'), block('qg_invite_on'), block('qg_invite_off'),
    ]},
    {kind: 'category', name: t('blk.cat.minigames'), colour: '20', contents: [
      {kind: 'block', type: 'qg_minigame', inputs: {NAME: {shadow: {type: 'text', fields: {TEXT: t('blk.mini-name')}}}}}, block('qg_on_minigame_end'),
      {kind: 'block', type: 'qg_minigame_look', inputs: {WIRE: {shadow: {type: 'text', fields: {TEXT: '#8fd18f'}}}}},
      {kind: 'block', type: 'qg_stop_minigame', inputs: {NAME: {shadow: {type: 'text', fields: {TEXT: t('blk.mini-name')}}}}},
    ]},
    {kind: 'category', name: t('blk.cat.team'), colour: '120', contents: [block('qg_show_mates'), block('qg_allow_pings'), block('qg_on_ping')]},
    {kind: 'category', name: t('blk.cat.zones'), colour: String(COLOR.zone), contents: [block('qg_pick_zone'), block('qg_pick_step'), 
      block('qg_on_enter'), block('qg_on_exit'), block('qg_on_item_in'), block('qg_on_item_out'), block('qg_event_item'), block('qg_in_zone'),
      block('qg_zone_on'), block('qg_zone_off'), block('qg_zone_show'), block('qg_zone_hide'), block('qg_invite_on'), block('qg_invite_off'),
      block('qg_zone_title'), block('qg_zone_state_set'), block('qg_zone_state_is'), block('qg_zone_lock'), block('qg_zone_unlock'), block('qg_zone_locked'),
      block('qg_navigate'), block('qg_nav_off'), block('qg_distance'),
      {kind: 'block', type: 'qg_timer', inputs: {SEC: shadowNum(60)}}, block('qg_on_timer'), block('qg_stop_timer'), block('qg_time_left'), block('qg_now'),
    ]},
    {kind: 'category', name: t('blk.cat.items'), colour: String(COLOR.item), contents: [block('qg_pick_cls'), 
      withItem('qg_give'), withItem('qg_take'), withItem('qg_place'), {kind: 'block', type: 'qg_set_prop', inputs: {VALUE: shadowNum(0)}},
      withItem('qg_has'), withItem('qg_in_hand'), block('qg_prop'), withItem('qg_title'), withItem('qg_set_look', {VALUE: shadowText('Шестерёнка')}), withItem('qg_look'), withItem('qg_item_hidden'), block('qg_count_of'), {kind: 'block', type: 'qg_take_of', inputs: {N: shadowNum(3)}}, {kind: 'block', type: 'qg_take_of_do', inputs: {N: shadowNum(3)}}, block('qg_item'), block('qg_backpack'), block('qg_items_in'), block('qg_items_of'), block('qg_prop_names'), block('qg_on_get'), block('qg_on_lose'), block('qg_on_hand'),
      block('qg_spawn'), block('qg_spawn_do'), withItem('qg_destroy'), withItem('qg_template_of'),
    ]},
    {kind: 'sep'},
    {kind: 'category', name: t('blk.cat.logic'), categorystyle: 'logic_category', contents: ['controls_if', 'logic_compare', 'logic_operation', 'logic_negate', 'logic_boolean', 'logic_null', 'logic_ternary'].map(block)},
    {kind: 'category', name: t('blk.cat.loops'), categorystyle: 'loop_category', contents: ['controls_repeat_ext', 'controls_whileUntil', 'controls_for', 'controls_forEach', 'controls_flow_statements'].map(block)},
    {kind: 'category', name: t('blk.cat.math'), categorystyle: 'math_category', contents: ['math_number', 'math_arithmetic', 'math_single', 'math_round', 'math_modulo', 'math_constrain', 'math_random_int', 'math_number_property', 'math_on_list'].map(block)},
    {kind: 'category', name: t('blk.cat.text'), categorystyle: 'text_category', contents: ['text', 'text_join', 'text_length', 'text_isEmpty', 'text_indexOf', 'text_charAt', 'text_getSubstring', 'text_changeCase', 'text_trim'].map(block)},
    {kind: 'category', name: t('blk.cat.lists'), categorystyle: 'list_category', contents: ['lists_create_with', 'lists_repeat', 'lists_length', 'lists_isEmpty', 'lists_indexOf', 'lists_getIndex', 'lists_setIndex', 'lists_getSublist', 'lists_sort'].map(block)},
    {kind: 'category', name: t('blk.cat.vars'), categorystyle: 'variable_category', custom: 'VARIABLE'},
    {kind: 'category', name: t('blk.cat.tables'), colour: '300', contents: [block('qg_pick_cls'), block('qg_pick_thing'), block('qg_table_new'), block('qg_table_from'),
      {kind: 'block', type: 'qg_table_get', inputs: {KEY: {shadow: {type: 'text', fields: {TEXT: 'аптечка'}}}}},
      {kind: 'block', type: 'qg_table_set', inputs: {KEY: {shadow: {type: 'text', fields: {TEXT: 'аптечка'}}}, VALUE: {shadow: {type: 'math_number', fields: {NUM: 10}}}}},
      {kind: 'block', type: 'qg_table_has', inputs: {KEY: {shadow: {type: 'text', fields: {TEXT: 'аптечка'}}}}},
      {kind: 'block', type: 'qg_table_remove', inputs: {KEY: {shadow: {type: 'text', fields: {TEXT: 'аптечка'}}}}}, block('qg_table_keys')]},
    {kind: 'category', name: t('blk.cat.functions'), categorystyle: 'procedure_category', custom: 'PROCEDURE'},
    {kind: 'category', name: t('blk.cat.library'), colour: '20', custom: 'QG_LIBRARY'}, // K5 (public/editor/library.js)
  ]});
}

/** Steps of a quest for the dropdowns: [[«№ · title», id]…] */
export function stepChoices(quest) {
  return (quest?.nodes || []).filter(n => n.type !== 'gather').map(n => [`📍 ${n.title || n.text?.slice(0, 30) || n.id} (${n.id})`, n.id]);
}
/** Things a block can point at: the instances (a class lies nowhere — it is a kind of thing). */
export function itemChoices(quest) {
  const items = quest?.items || [];
  return items.filter(it => it.of).map(it => { const c = items.find(x => x.id === it.of) || {};
    return [`${it.icon || c.icon || '📦'} ${it.title || c.title || it.id} (${it.id})`, it.id]; });
}
/** Item classes for «создать копию» (spawn) and «все вещи класса». */
export function classChoices(quest) {
  return (quest?.items || []).filter(it => !it.of).map(it => [`${it.icon || '📦'} ${it.title || it.id} (${it.id})`, it.id]);
}
export function hudChoices(quest) {
  return (quest?.hud || []).map(x => [`${x.icon ? `${x.icon} ` : ''}${x.title || x.id} (${x.id})`, x.id]);
}
export function actChoices(quest) {
  return (quest?.activities || []).map(a => [`🏁 ${a.title || a.id} (${a.id})`, a.id]);
}
export function charChoices(quest) {
  return (quest?.characters || []).map(c => [`${c.icon || '🧑'} ${c.title || c.id} (${c.id})`, c.id]);
}
/** The quest's mini-games (D-050) for «начать мини-игру»: first in the list, before the bare kinds. */
export function miniChoices(quest) {
  return (Array.isArray(quest?.minigames) ? quest.minigames : []).map(m => [`🧩 ${m.title || m.id} (${m.id})`, m.id]);
}
export function zoneChoices(quest) {
  return (quest?.zones || []).map(z => [`◎ ${z.title || z.id} (${z.id})`, z.id]);
}
export function varChoices(quest) {
  return (quest?.vars || []).map(v => [v.id, v.id]);
}

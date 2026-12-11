// The blocks reference (owner 2026-12-07: «сделай это так как принято в игровой индустрии»): generated from the same
// definitions the editor builds its toolbox from — as Roblox publishes its API dump, Unity its Scripting Reference,
// JSDoc a library's docs. docs/BLOCKS.md is never written by hand; tests/blocks-reference.test.mjs fails when it is
// out of date. Run: `node scripts/blocks-reference.mjs` (writes docs/BLOCKS.md).
//
// The game blocks are read through a small stand-in for Blockly (the same calls the editor makes), so the text of a
// block, its tooltip and its JavaScript come from public/editor/blocks.js itself. Blockly's own blocks (Logic, Loops,
// Maths, Text, Lists, Variables, Functions) are Blockly 12.5.1 — their labels are Blockly's Russian messages.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineGameBlocks, toolbox, EVENT_BLOCKS} from '../public/editor/blocks.js';
import {DIALOG_API} from '../public/engine/dialog.js';
import {SCRIPT_ACTIONS, SCRIPT_EVENTS, READ_API} from '../public/engine/script.js';
import {APP} from '../public/version.js';
import {t} from '../public/i18n.js';

const OUT = fileURLToPath(new URL('../docs/BLOCKS.md', import.meta.url));
const OUT_API = fileURLToPath(new URL('../public/editor/api-reference.js', import.meta.url));

// --- a stand-in for Blockly: records the fields of a block and runs its JavaScript generator ------------------------
// what a dropdown of the quest's objects lists: by the field's name or the picker's kind
const CHOICE = {STEP: 'шаг', ITEM: 'предмет', ZONE: 'зона', CHAR: 'персонаж', ACT: 'активность', VAR: 'переменная игры', OBJ: 'персонаж или предмет',
  NAME: 'звук', FN: 'функция с результатом', CLS: 'класс предмета', IND: 'индикатор', HUD: 'индикатор', zone: 'зона', char: 'персонаж', act: 'активность', cls: 'класс предмета',
  goal: 'цель', where: 'куда', place: 'место', step: 'шаг', obj: 'персонаж или предмет', fog: 'место тумана', ind: 'индикатор', thing: 'вещь, зона, персонаж или активность'};
class Field {
  constructor(kind, value) { this.kind = kind; this.value = value; this.name = null; }
  label() {
    if (this.kind === 'dropdown') {
      if (typeof this.value === 'function') return `[▾ ${CHOICE[this.name] ?? 'выбор'}]`;
      return `[${this.value.map(o => o[0]).join(' / ')}]`;
    }
    if (this.kind === 'checkbox') return '[☑]';
    return `[${this.value}]`;
  }
}
const FakeBlockly = {
  Blocks: {},
  FieldDropdown: class extends Field { constructor(v) { super('dropdown', v); } },
  FieldTextInput: class extends Field { constructor(v) { super('text', v); } },
  FieldNumber: class extends Field { constructor(v) { super('number', v); } },
  FieldCheckbox: class extends Field { constructor(v) { super('checkbox', v); } },
};
const ORDER = new Proxy({}, {get: () => 0});
const js = new Proxy({
  forBlock: {},
  addReservedWords() {},
  valueToCode: (b, name) => `‹${name}›`,
  statementToCode: () => '  …\n',
}, {get: (o, k) => (k in o ? o[k] : typeof k === 'string' && k.startsWith('ORDER_') ? ORDER[k] : undefined)});

function record(type) {
  const rec = {inputs: [], output: false, statement: false, tip: ''};
  const input = (kind, name) => {
    const inp = {kind, name, fields: []};
    rec.inputs.push(inp);
    const api = {appendField: (f, name) => { if (f instanceof Field) f.name = name ?? null; inp.fields.push(f); return api; }, setCheck: () => api, setAlign: () => api};
    return api;
  };
  const block = new Proxy({
    appendDummyInput: () => input('dummy'),
    appendValueInput: name => input('value', name),
    appendStatementInput: name => input('statement', name),
    setOutput: () => { rec.output = true; },
    setPreviousStatement: () => { rec.statement = true; },
    setTooltip: tip => { rec.tip = String(tip); },
  }, {get: (o, k) => (k in o ? o[k] : () => null)});
  FakeBlockly.Blocks[type].init.call(block);
  const pick = /^qg_pick_(\w+)$/.exec(type);
  if (pick) for (const inp of rec.inputs) for (const f of inp.fields) if (f instanceof Field) f.name = pick[1];
  return rec;
}
function codeOf(type) {
  const gen = js.forBlock[type];
  if (!gen) return '';
  const b = new Proxy({getFieldValue: name => `‹${name}›`}, {get: (o, k) => (k in o ? o[k] : () => null)});
  try {
    const out = gen(b);
    return String(Array.isArray(out) ? out[0] : out).replace(/\s*\n\s*/g, ' ').trim();
  } catch { return ''; }
}

// a default of a socket, from the toolbox (a shadow block: a number, a text, a choice)
function shadowLabel(shadow) {
  if (!shadow) return null;
  if (shadow.type === 'math_number') return String(shadow.fields?.NUM ?? 0);
  if (shadow.type === 'text') return `"${shadow.fields?.TEXT ?? ''}"`;
  if (shadow.type?.startsWith('qg_pick_')) return `▾ ${CHOICE[shadow.type.slice(8)] ?? 'выбор'}`;
  if (shadow.type === 'qg_text_pick') return '▾ имя';
  return shadow.type;
}
function blockText(rec, inputs = {}) {
  const parts = [];
  for (const inp of rec.inputs) {
    if (inp.kind === 'statement') { parts.push(`${inp.fields.map(f => (f instanceof Field ? f.label() : String(f))).join(' ')} …`.trim()); continue; }
    parts.push(...inp.fields.map(f => (f instanceof Field ? f.label() : String(f))));
    if (inp.kind === 'value') parts.push(`⟨${shadowLabel(inputs[inp.name]?.shadow) ?? inp.name.toLowerCase()}⟩`);
  }
  return parts.filter(Boolean).join(' ');
}

const API = new Set([...SCRIPT_ACTIONS, ...Object.keys(SCRIPT_EVENTS)]);
function apiOf(code) {
  const m = /^(?:if \()?\s*!?([A-Za-z_]\w*)\(/.exec(code);
  return m && API.has(m[1]) ? m[1] : null;
}
const cell = s => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

// --- Blockly's own blocks (Blockly 12.5.1, its Russian messages) --------------------------------------------------
const STANDARD = {
  controls_if: ['если ⟨условие⟩ выполнить … (⚙: иначе если / иначе)', 'Условие: делать одно или другое.', 'if (c) { … } else if (d) { … } else { … }'],
  logic_compare: ['⟨a⟩ [= / ≠ / < / ≤ / > / ≥] ⟨b⟩', 'Сравнение двух значений.', 'a == b'],
  logic_operation: ['⟨a⟩ [и / или] ⟨b⟩', 'Оба условия / хотя бы одно.', 'a && b'],
  logic_negate: ['не ⟨x⟩', 'Наоборот.', '!x'],
  logic_boolean: ['[истина / ложь]', 'Да или нет.', 'true'],
  logic_null: ['ничто', 'Пусто (нет значения).', 'null'],
  logic_ternary: ['выбрать по ⟨условие⟩ если истина ⟨a⟩ если ложь ⟨b⟩', 'Одно из двух значений.', 'c ? a : b'],
  controls_repeat_ext: ['повторить ⟨10⟩ раз выполнить …', 'Повторить несколько раз.', 'for (var count = 0; count < 10; count++) { … }'],
  controls_whileUntil: ['[повторять, пока / повторять, пока не] ⟨условие⟩ выполнить …', 'Цикл с условием.', 'while (c) { … }'],
  controls_for: ['цикл по [i] от ⟨1⟩ до ⟨10⟩ с шагом ⟨1⟩ …', 'Счётчик от … до.', 'for (i = 1; i <= 10; i++) { … }'],
  controls_forEach: ['для каждого элемента [j] в списке ⟨список⟩ …', 'Перебрать список.', 'for (var j_index in list) { j = list[j_index]; … }'],
  controls_flow_statements: ['[выйти из цикла / перейти к следующему шагу цикла]', 'break / continue.', 'break;'],
  math_number: ['⟨0⟩', 'Число.', '0'],
  math_arithmetic: ['⟨a⟩ [+ / − / × / ÷ / ^] ⟨b⟩', 'Арифметика.', 'a + b'],
  math_single: ['[квадратный корень / модуль / − / ln / log10 / e^ / 10^] ⟨x⟩', 'Функция от числа.', 'Math.sqrt(x)'],
  math_round: ['[округлить / округлить к большему / округлить к меньшему] ⟨x⟩', 'Округление.', 'Math.round(x)'],
  math_modulo: ['остаток от ⟨a⟩ ÷ ⟨b⟩', 'Остаток от деления.', 'a % b'],
  math_constrain: ['ограничить ⟨x⟩ снизу ⟨lo⟩ сверху ⟨hi⟩', 'Удержать число в рамках.', 'Math.min(Math.max(x, lo), hi)'],
  math_random_int: ['случайное целое число от ⟨1⟩ до ⟨100⟩', 'Случайное целое — повторяемое случайное игры (от зерна).', 'mathRandomInt(1, 100)'],
  math_number_property: ['⟨x⟩ [чётное / нечётное / простое / целое / положительное / отрицательное / делится на]', 'Свойство числа: да или нет.', 'x % 2 === 0'],
  math_on_list: ['[сумма списка / наименьшее в списке / наибольшее в списке / среднее арифметическое списка / … / случайный элемент списка] ⟨список⟩', 'Посчитать по списку.', 'list.reduce(function (x, y) { return x + y; }, 0)'],
  text: ['"⟨текст⟩"', 'Текст.', "'текст'"],
  text_join: ['создать текст из ⟨a⟩ ⟨b⟩ … (⚙ — сколько частей)', 'Склеить текст.', 'String(a) + String(b)'],
  text_length: ['длина ⟨текст⟩', 'Сколько букв.', 'x.length'],
  text_isEmpty: ['⟨текст⟩ пуст', 'Пустой ли текст.', '!x.length'],
  text_indexOf: ['в тексте ⟨x⟩ [найти первое / последнее вхождение текста] ⟨y⟩', 'Где встречается (с 1; 0 — нет).', 'x.indexOf(y) + 1'],
  text_charAt: ['в тексте ⟨x⟩ [взять букву № / …] ⟨n⟩', 'Одна буква (счёт с 1).', 'x.charAt(n - 1)'],
  text_getSubstring: ['в тексте ⟨x⟩ взять подстроку с … по …', 'Часть текста (счёт с 1).', 'x.slice(a - 1, b)'],
  text_changeCase: ['[в ЗАГЛАВНЫЕ БУКВЫ / в строчные буквы / в Заглавные Начальные Буквы] ⟨x⟩', 'Регистр букв.', 'x.toUpperCase()'],
  text_trim: ['[обрезать пробелы с двух сторон / …] ⟨x⟩', 'Убрать пробелы.', 'x.trim()'],
  lists_create_with: ['создать список из ⟨a⟩ ⟨b⟩ … (⚙ — сколько элементов)', 'Новый список.', '[a, b, c]'],
  lists_repeat: ['создать список из элемента ⟨x⟩, повторяющегося ⟨n⟩ раз', 'Список из одинаковых.', 'listsRepeat(x, n)'],
  lists_length: ['длина ⟨список⟩', 'Сколько элементов.', 'list.length'],
  lists_isEmpty: ['⟨список⟩ пуст', 'Пустой ли список.', '!list.length'],
  lists_indexOf: ['в списке ⟨list⟩ [найти первое / последнее вхождение элемента] ⟨x⟩', 'Номер элемента (с 1; 0 — нет).', 'list.indexOf(x) + 1'],
  lists_getIndex: ['в списке ⟨list⟩ [взять / взять и удалить / удалить] [№ / первый / последний / произвольный] ⟨n⟩', 'Элемент списка (счёт с 1).', 'list[n - 1]'],
  lists_setIndex: ['в списке ⟨list⟩ [присвоить / вставить в] [№ / первый / последний / произвольный] ⟨n⟩ ⟨x⟩', 'Поменять или вставить элемент.', 'list[n - 1] = x;'],
  lists_getSublist: ['в списке ⟨list⟩ взять подсписок с № ⟨a⟩ по № ⟨b⟩', 'Часть списка.', 'list.slice(a - 1, b)'],
  lists_sort: ['сортировать [числовая / по алфавиту / …] [↑ / ↓] ⟨список⟩', 'Отсортированная копия.', 'list.slice().sort(…)'],
};

export function blocksReference() {
  for (const k of Object.keys(FakeBlockly.Blocks)) delete FakeBlockly.Blocks[k];
  defineGameBlocks(FakeBlockly, js, {steps: () => [], vars: () => [], items: () => [], zones: () => [], chars: () => [], acts: () => [], hud: () => []});
  const tb = toolbox();
  const out = [];
  out.push('# Справочник кубиков — Quest Game', '',
    `> Создан автоматически из кода редактора (\`scripts/blocks-reference.mjs\`) для версии ${APP.version} ${APP.build}. Не править руками:`,
    '> тест `tests/blocks-reference.test.mjs` сверяет файл с кодом; обновить — `node scripts/blocks-reference.mjs`.', '',
    'Категории — в том же порядке, что в панели кубиков. Для каждого кубика: надпись, подсказка из редактора, код JavaScript,',
    'который из него получается, и можно ли вызвать эту функцию из диалога Ink (`{has("key")}`, `~ give("kit")`).', '',
    'Обозначения: `⟨…⟩` — гнездо для значения (в нём — что стоит по умолчанию), `[a / b]` — выбор из списка, `[▾ выбор]` — список',
    'объектов квеста (шаги, зоны, персонажи…), `…` — место для кубиков внутри, `‹NAME›` в коде — то, что подставится из кубика.',
    'Язык сценария и функции игры — [`SCENARIO_LANGUAGE.md`](SCENARIO_LANGUAGE.md).', '');
  const cats = tb.contents.filter(c => c.kind === 'category');
  out.push('## Категории', '', ...cats.map((c, i) => `${i + 1}. [${c.name}](#${slug(c.name)})`), '');
  for (const c of cats) {
    out.push(`## ${c.name}`, '');
    if (c.custom === 'VARIABLE') { out.push(...VARIABLES, ''); continue; }
    if (c.custom === 'PROCEDURE') { out.push(...FUNCTIONS, ''); continue; }
    if (c.custom) { out.push(...LIBRARY, ''); continue; }
    out.push('| Кубик | Что делает | Код | Ink |', '|---|---|---|---|');
    const seen = new Set();
    for (const b of c.contents || []) {
      if (b.kind !== 'block' || seen.has(b.type)) continue;
      seen.add(b.type);
      if (STANDARD[b.type]) {
        const [label, what, code] = STANDARD[b.type];
        out.push(`| ${cell(label)} | ${cell(what)} | \`${cell(code)}\` | |`);
        continue;
      }
      if (!FakeBlockly.Blocks[b.type]) { out.push(`| \`${b.type}\` | | | |`); continue; }
      const rec = record(b.type);
      const code = codeOf(b.type);
      const api = apiOf(code);
      const kind = EVENT_BLOCKS[b.type] ? '🟧 событие: ' : rec.output ? '' : '';
      const ink = api && DIALOG_API.includes(api) ? '✓' : '';
      out.push(`| ${kind}${cell(blockText(rec, b.inputs))} | ${cell(rec.tip)} | \`${cell(code || '—')}\` | ${ink} |`);
    }
    out.push('');
  }
  out.push('## Диалоги Ink', '',
    `Функции игры, доступные в Ink без объявлений: ${DIALOG_API.map(n => `\`${n}\``).join(', ')}.`,
    'Плюс свои функции сценария верхнего уровня (категории «Функции» и «Библиотека»), если имя — латиницей: `{price("ammo")}` — чтение,',
    '`~ buy("ammo")` — действие отдельной строкой. Подробно — `SCENARIO_LANGUAGE.md`, раздел 35.', '');
  return out.join('\n');
}
/**
 * The game API for the code editor's hints (owner 2026-12-11, CodeMirror): every function of the scenario API with
 * the code its block makes and the block's tooltip — from the same definitions as docs/BLOCKS.md, as an IDE takes its
 * IntelliSense from the engine's API dump. → [{name, kind: 'event'|'action'|'read', code, tip, ink}], sorted by name.
 */
export function apiReference() {
  for (const k of Object.keys(FakeBlockly.Blocks)) delete FakeBlockly.Blocks[k];
  defineGameBlocks(FakeBlockly, js, {steps: () => [], vars: () => [], items: () => [], zones: () => [], chars: () => [], acts: () => [], hud: () => []});
  const byName = new Map();
  for (const c of toolbox().contents.filter(x => x.kind === 'category')) {
    for (const b of c.contents || []) {
      if (b.kind !== 'block' || !FakeBlockly.Blocks[b.type] || STANDARD[b.type]) continue;
      const code = codeOf(b.type);
      const name = apiOf(code);
      if (!name || byName.has(name)) continue;
      byName.set(name, {code, tip: record(b.type).tip});
    }
  }
  return [...API].sort().map(name => ({
    name,
    kind: name in SCRIPT_EVENTS ? 'event' : READ_API.includes(name) ? 'read' : 'action',
    code: byName.get(name)?.code || '',
    tip: byName.get(name)?.tip || '',
    ink: DIALOG_API.includes(name),
  }));
}
/** public/editor/api-reference.js — the generated module the code editor imports. */
export function apiReferenceModule() {
  return [`// Generated by scripts/blocks-reference.mjs for ${APP.version} ${APP.build} — do not edit: \`node scripts/blocks-reference.mjs\`.`,
    '// The game API with the code of its block and the block\'s tooltip (the code editor\'s hints; tests/blocks-reference.test.mjs).',
    `export const API_REFERENCE = Object.freeze(${JSON.stringify(apiReference(), null, 1)});`, ''].join('\n');
}
function slug(name) { return name.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-'); }

const VARIABLES = [
  'Переменные самого кода (в отличие от игровых переменных `get`/`set` в категории «Игра»). Кнопка «Создать переменную…».',
  '',
  '| Кубик | Что делает | Код |', '|---|---|---|',
  '| присвоить [x] = ⟨значение⟩ | Записать значение. | `x = value;` |',
  '| увеличить [x] на ⟨1⟩ | Прибавить к числу. | `x = (typeof x === \'number\' ? x : 0) + 1;` |',
  '| [x] | Прочитать значение. | `x` |',
  '',
  'Переменные кода **помнят** значение между событиями (числа, тексты, списки, таблицы — до 20 000 знаков на переменную): их видят',
  'все обработчики и функции, в том числе вызванные из диалога. Имена функций игры (`get`, `log`, `onStart`…) заняты: переменная с таким',
  'именем получит в коде имя `get2`.',
];
const FUNCTIONS = [
  'Свои функции — стандартные кубики Blockly «Процедуры». Категория пустая, пока функций нет; после создания функции здесь же',
  'появляется кубик её вызова.',
  '',
  '| Кубик | Что делает | Код |', '|---|---|---|',
  '| чтобы [выполнить что-то] с: x, y … | Функция без результата (действие). | `function name(x, y) { … }` |',
  '| чтобы [выполнить что-то] с: x, y … вернуть ⟨значение⟩ | Функция с результатом. | `function name(x, y) { …; return value; }` |',
  '| если ⟨условие⟩ вернуть ⟨значение⟩ | Досрочный выход из функции (только внутри функции). | `if (c) { return value; }` |',
  '| [имя] с: ⟨x⟩ ⟨y⟩ | Вызов: команда или значение (появляется после создания функции). | `name(x, y)` |',
  '',
  '**Как добавить параметры.** Нажать ⚙ (шестерёнку) на кубике функции → в открывшемся окошке перетащить «имя параметра:» внутрь',
  '«параметры» и назвать его. Параметры внутри функции — обычные переменные кода (категория «Переменные кода»).',
  '',
  '**Имя функции.** По умолчанию «выполнить что-то». Если функцию будет вызывать диалог Ink — имя **латиницей** (`price`, `buy`):',
  'русское имя Blockly записывает в коде как `_D1_86…`, из диалога его не вызвать (редактор предупредит под полем диалога).',
  '',
  'Пример — торговец (цены в таблице `buyPrices`):',
  '```js',
  'function price(item) {',
  '  if (__qgGet(buyPrices, item) === null) { error("нет цены у " + item); }  // «остановить с ошибкой»',
  '  return __qgGet(buyPrices, item);',
  '}',
  'function buy(item) {',
  '  var p = price(item);',
  '  if (get("coins") < p) { return false; }',
  '  add("coins", -p); spawn(item, "player");',
  '  return true;',
  '}',
  '```',
];
const LIBRARY = [
  'Рецепты сценарного отдела (K5): готовые функции из кубиков, сохранённые через «Сохранить в библиотеку» на кубике функции.',
  'Рецепт вставляется в квест копией; более новая версия предлагается кнопкой «Обновить». Работают так же, как свои функции',
  '(категория «Функции»): параметры, результат, вызов из диалога Ink по латинскому имени. Содержимое библиотеки — в облаке',
  'организатора, не в этом справочнике.',
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(OUT, `${blocksReference()}\n`);
  writeFileSync(OUT_API, apiReferenceModule());
  console.log(`${OUT} — ${t('blk.cat.game')}…`);
}

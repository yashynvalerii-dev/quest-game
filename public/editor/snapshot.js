// «Скопировать для сценариста» (owner 2026-12-06): instead of a screenshot of the blocks — which the scenarist has to
// read with machine vision, at a high token cost — the same picture as text: the world's objects with their ids, every
// block stack as it stands on the screen (top to bottom, left to right, nested by indent, loose and disabled ones
// marked), the JS the engine runs, and the checks. Pure text building here; reading the Blockly workspace too.

const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);

/** One block stack of the workspace as text lines: the block's own words, value inputs inline, statements indented. */
export function blockLines(B, block, depth = 0, out = []) {
  for (let b = block; b; b = b.getNextBlock()) {
    const pad = '  '.repeat(depth);
    const words = [];
    const nested = [];
    for (const input of b.inputList) {
      if (!input.isVisible?.() && input.isVisible) continue;
      for (const f of input.fieldRow) { const s = String(f.getText?.() ?? '').trim(); if (s) words.push(s); }
      const child = input.connection?.targetBlock();
      if (!child) continue;
      if (input.connection.type === B.NEXT_STATEMENT || input.connection.type === B.ConnectionType?.NEXT_STATEMENT) nested.push(child);
      else words.push(`[${inline(child)}]`);
    }
    const flags = [b.isEnabled?.() === false || b.disabled ? '(отключён)' : null, b.isCollapsed?.() ? '(свёрнут)' : null].filter(Boolean);
    out.push(`${pad}${words.join(' ')}${flags.length ? ` ${flags.join(' ')}` : ''}`);
    for (const n of nested) blockLines(B, n, depth + 1, out);
  }
  return out;
}
const inline = b => String(b.toString?.() ?? b.type).replace(/\s+/g, ' ').trim();

/** The workspace's top stacks in reading order: [{lines, x, y, loose}] — loose = not in an event or a function. */
export function workspaceStacks(B, ws, isEvent) {
  return ws.getTopBlocks(true).filter(b => !b.isShadow()).map(b => {
    const xy = b.getRelativeToSurfaceXY();
    return {lines: blockLines(B, b), x: Math.round(xy.x), y: Math.round(xy.y), loose: !isEvent(b)};
  });
}

// --- the world on the ground (owner 2026-12-06: «Точные координаты можно передавать сценаристу») ---------------------
const R = 6371000, rad = d => d * Math.PI / 180;
const metres = (a, b) => { const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
const ll = p => `${Number(p.lat).toFixed(6)}, ${Number(p.lon).toFixed(6)}`;
/** A place in words: the form, its size, margins, coordinates (and the corners of a drawn form). */
export function placeText(p) {
  if (!p || !Number.isFinite(p.lat)) return 'места нет';
  const margins = `запас GPS ${p.playerRadiusM ?? 0} м, выход +${p.exitBufferPct ?? 15} %`;
  if (p.kind === 'object' && p.shape) {
    const pts = p.shape.type === 'area' ? p.shape.rings[0] : p.shape.path;
    const what = p.osm ? `по контуру объекта карты (${[p.osm.label, p.osm.type, p.osm.id].filter(Boolean).join(', ')})` : 'нарисованная форма';
    const corners = !p.osm && pts?.length <= 40 ? `; углы: ${pts.map(q => `${q[0]}, ${q[1]}`).join(' | ')}` : '';
    return `${what}, ${p.shape.type === 'area' ? 'площадь' : 'линия'}, ${pts?.length ?? 0} точек, центр ${ll(p)}; ${margins}${corners}`;
  }
  return `круг ${p.radiusM ?? 0} м, центр ${ll(p)}; ${margins}`;
}
/** Every object with a place, its form, and its three nearest neighbours — how the world lies on the ground. */
export function worldText(q) {
  const spots = [
    ...(q.zones || []).map(z => ({id: z.id, name: `зона «${z.title || z.id}»`, place: z.place, props: z.props, extra: z.visible ? 'видна игроку' : 'не видна игроку'})),
    ...(q.characters || []).map(c => ({id: c.id, name: `персонаж «${c.title || c.id}»`, place: c.place, props: c.props, extra: c.visible === false ? 'скрыт в начале' : ''})),
    ...(q.nodes || []).filter(n => n.type === 'task' && Number.isFinite(n.place?.lat)).map(n => ({id: n.id, name: `задание «${n.title || n.id}»`, place: n.place, extra: n.activity ? `активность ${n.activity}` : ''})),
  ];
  const out = ['', '## Мир на местности (точные координаты — только для сценариста; в Git и письма dev-hub не класть)'];
  if (q.settings?.labStart) out.push(`🚩 старт игрока в лаборатории: ${ll(q.settings.labStart)}`);
  for (const s of spots) out.push(`- ${s.id} — ${s.name}: ${placeText(s.place)}${s.extra ? ` · ${s.extra}` : ''}${Object.keys(s.props || {}).length ? ` · свойства ${JSON.stringify(s.props)}` : ''}`);
  // task places that are not points (D-042): a reference to a zone, or none
  for (const n of (q.nodes || []).filter(x => x.type === 'task' && !Number.isFinite(x.place?.lat))) {
    out.push(`- ${n.id} — задание «${n.title || n.id}»: ${n.place?.kind === 'zone' ? `место — зона ${n.place.zone}` : 'без места'}`);
  }
  const lying = (q.items || []).filter(i => i.of && i.start?.where === 'step').map(i => `${i.id} (${i.title || i.of}) лежит в ${i.start.step}`);
  if (lying.length) out.push(`Вещи на местах: ${lying.join('; ')}`);
  if (spots.length > 1) {
    out.push('', 'Ближайшие соседи (м между центрами):');
    for (const s of spots) {
      const near = spots.filter(o => o !== s).map(o => [o.id, metres(s.place, o.place)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
      out.push(`- ${s.id}: ${near.map(([id, m]) => `${id} ${m}`).join(', ')}`);
    }
  }
  return out;
}

// Effective defaults of optional fields — what the engine does when a field is absent (QA 2026-12-09: the report must
// tell «not set» from false and 0). Keep in step with public/quest/format.js and the engine.
export const FIELD_DEFAULTS = Object.freeze({
  activity: {launch: 'auto', repeat: false, abandon: false, timeLimit: 'нет', scoring: 'как у игры', customer: 'нет', reward: 'нет', abandonText: 'нет'},
  task: {activity: 'нет', place: 'нет места', show: 'text', ends: false},
  finish: {ends: false},
  zone: {visible: false, alert: false, commands: '[]', text: 'нет'},
  minigame: {params: 'по умолчанию вида', rules: 'стандартные', colours: 'стандартные'},
  character: {visible: true, commands: '[]', dialog: 'нет'},
  item: {hidden: false, props: '{}', start: 'нигде'},
});
const KIND_OF = {activities: 'activity', zones: 'zone', characters: 'character', items: 'item', minigames: 'minigame'};
// a place without its coordinates (a report for others); with them only in «Мир на местности» (world: true)
function redactPlace(p, world) {
  if (!p || typeof p !== 'object' || world) return p;
  const {lat, lon, shape, ...rest} = p;
  return {...rest, ...(Number.isFinite(lat) ? {центр: 'скрыт'} : {}), ...(shape ? {форма: `${shape.type}, ${(shape.rings?.[0] || shape.path || []).length} точек`} : {})};
}
/**
 * Every saved parameter of every component, straight from the scenario model (one source of truth, QA 2026-12-09):
 * the object as stored, one line each, and which optional fields are absent and so take the engine's default.
 * New fields of the model appear by themselves. Ink and the code are shown in their own sections.
 */
export function paramsText(q, {world = false} = {}) {
  const out = ['', '## Все параметры (как сохранены в сценарии; «не задано → …» — что движок берёт по умолчанию)',
    `Формат: ${q.format || '?'} v${q.formatVersion ?? '?'} · статус ${q.status || '?'}${q.updatedAt ? ` · сохранено ${String(q.updatedAt).slice(0, 16)}` : ''}`];
  const line = (kind, o) => {
    const shown = {...o};
    if ('place' in shown) shown.place = redactPlace(shown.place, world);
    if (kind === 'character' && shown.dialog) shown.dialog = `Ink, ${String(shown.dialog).split('\n').length} строк (ниже)`;
    const defs = FIELD_DEFAULTS[kind] || {};
    const absent = Object.entries(defs).filter(([k]) => !(k in o)).map(([k, v]) => `${k} → ${v}`);
    return `- ${JSON.stringify(shown)}${absent.length ? ` · не задано: ${absent.join(', ')}` : ''}`;
  };
  for (const [key, title] of [['activities', 'Активности'], ['nodes', 'Шаги (задания, финалы)'], ['edges', 'Переходы'], ['zones', 'Зоны'],
    ['characters', 'Персонажи'], ['items', 'Предметы (классы и экземпляры)'], ['vars', 'Переменные'], ['hud', 'Панель игрока'], ['minigames', 'Мини-игры'],
    ['participants', 'Участники'], ['names', 'Имена объектов'], ['labels', 'Подписи карты']]) {
    const list = Array.isArray(q[key]) ? q[key] : q[key] && typeof q[key] === 'object' ? Object.entries(q[key]).map(([k, v]) => ({[k]: v})) : [];
    out.push('', `### ${title}: ${list.length}`);
    for (const o of list) out.push(line(key === 'nodes' ? o.type : KIND_OF[key], o));
  }
  out.push('', `### Настройки игры`, `- ${JSON.stringify(q.settings || {})}`);
  out.push(`### Сценарий: ${q.script?.mode === 'code' ? 'ведётся кодом JS' : 'кубики Blockly → JS'} · кода ${String(q.script?.code || '').length} знаков`);
  return out;
}

/** The text for the clipboard. */
export function snapshotText({quest, stacks, code, findings = [], build = '', now = new Date(), world = false}) {
  const q = quest || {};
  const list = (title, items) => (items.length ? [`${title}: ${items.join('; ')}`] : [`${title}: —`]);
  const vars = (q.vars || []).map(v => `${v.id} (${v.kind}${v.initial !== undefined && v.initial !== null ? ` = ${JSON.stringify(v.initial)}` : ''})`);
  const out = [
    `# Логика квеста «${q.title || q.id}» (${q.id}) — для сценариста`,
    `Сборка сайта: ${build} · снято: ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    '## Объекты мира (id «название»)',
    ...list('Зоны', (q.zones || []).map(z => `◎ ${z.title || z.id} (${z.id})`)),
    ...list('Персонажи', (q.characters || []).map(c => `${c.icon || '🧑'} ${c.title || c.id} (${c.id})${(c.commands || []).length ? ` [кнопки: ${c.commands.map(x => `${x.id} «${x.title || ''}»`).join(', ')}]` : ''}${c.visible === false ? ' (скрыт)' : ''}${c.dialog?.trim() ? ' [диалог Ink]' : ''}`)),
    ...list('Классы предметов', (q.items || []).filter(i => !i.of).map(i => `${i.icon || '📦'} ${i.title || i.id} (${i.id})${i.hidden ? ' [спрятан]' : ''}${Object.keys(i.props || {}).length ? ` ${JSON.stringify(i.props)}` : ''}`)),
    ...list('Экземпляры', (q.items || []).filter(i => i.of).map(i => `${i.id} — ${i.of}${i.title ? ` «${i.title}»` : ''}${typeof i.hidden === 'boolean' ? (i.hidden ? ' [спрятан]' : ' [виден]') : ''}${i.props ? ` ${JSON.stringify(i.props)}` : ''}${i.start?.where && i.start.where !== 'nowhere' ? ` (${i.start.where === 'step' ? `в ${i.start.step}` : 'в рюкзаке'})` : ''}`)),
    ...list('Активности', (q.activities || []).map(a => `🏁 ${a.title || a.id} (${a.id}) — ${a.launch === 'block' ? 'кубиком' : 'сразу'}`)),
    ...list('Задания', (q.nodes || []).filter(n => n.type === 'task').map(n => `${n.id} «${n.title || ''}»${n.activity ? ` [${n.activity}]` : ''}`)),
    ...list('Переменные', vars),
    ...list('Панель игрока', (q.hud || []).map(x => `${x.id} «${x.title || ''}»${x.source ? ` (${x.source.kind}${x.source.ref ? ` ${x.source.ref}` : ''}${x.source.prop ? `.${x.source.prop}` : ''})` : ''}`)),
    `Настройки: ${JSON.stringify(q.settings || {})}`,
    ...(world ? worldText(q) : []),
    ...paramsText(q, {world}),
    '',
    stacks ? `## Блоки на экране (${stacks.length} ${plural(stacks.length, 'группа', 'группы', 'групп')}; сверху вниз, слева направо; отступ — вложенность)` : '## Блоки',
  ];
  if (!stacks) out.push(q.script?.mode === 'code' ? '— квест ведётся кодом JS (ниже), кубиков нет' : '— блоки не открыты в этой сессии: код JS ниже — то, что они делают (откройте «Логику» для списка блоков)');
  else if (!stacks.length) out.push('— блоков нет');
  (stacks || []).forEach((s, i) => {
    out.push('', `${i + 1}. (x ${s.x}, y ${s.y})${s.loose ? ' ⚠ НЕ подключено к событию — не выполняется' : ''}`);
    for (const line of s.lines) out.push(`   ${line}`);
  });
  // Ink dialogues: the scenarist reads them as text
  for (const c of (q.characters || []).filter(x => x.dialog?.trim())) out.push('', `## Диалог «${c.title || c.id}» (${c.id}), Ink`, '```ink', c.dialog.trim(), '```');
  out.push('', '## Код JS, который выполняет движок', '```js', (code || '').trim() || '// пусто', '```');
  out.push('', '## Проверка');
  if (!findings.length) out.push('— замечаний нет');
  for (const f of findings) out.push(`- ${f.level === 'error' ? '❌' : '⚠️'} ${f.text}`);
  return out.join('\n');
}

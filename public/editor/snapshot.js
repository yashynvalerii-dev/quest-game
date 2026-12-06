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

/** The text for the clipboard. */
export function snapshotText({quest, stacks, code, findings = [], build = '', now = new Date()}) {
  const q = quest || {};
  const list = (title, items) => (items.length ? [`${title}: ${items.join('; ')}`] : [`${title}: —`]);
  const vars = (q.vars || []).map(v => `${v.id} (${v.kind}${v.initial !== undefined && v.initial !== null ? ` = ${JSON.stringify(v.initial)}` : ''})`);
  const out = [
    `# Логика квеста «${q.title || q.id}» (${q.id}) — для сценариста`,
    `Сборка сайта: ${build} · снято: ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    '## Объекты мира (id «название»)',
    ...list('Зоны', (q.zones || []).map(z => `${z.id} «${z.title || ''}»`)),
    ...list('Персонажи', (q.characters || []).map(c => `${c.id} «${c.title || ''}»${(c.commands || []).length ? ` [кнопки: ${c.commands.map(x => `${x.id} «${x.title || ''}»`).join(', ')}]` : ''}${c.visible === false ? ' (скрыт)' : ''}${c.dialog?.trim() ? ' [диалог Ink]' : ''}`)),
    ...list('Классы предметов', (q.items || []).filter(i => !i.of).map(i => `${i.id} «${i.title || ''}»${i.hidden ? ' [спрятан]' : ''}${Object.keys(i.props || {}).length ? ` ${JSON.stringify(i.props)}` : ''}`)),
    ...list('Экземпляры', (q.items || []).filter(i => i.of).map(i => `${i.id} — ${i.of}${i.title ? ` «${i.title}»` : ''}${typeof i.hidden === 'boolean' ? (i.hidden ? ' [спрятан]' : ' [виден]') : ''}${i.props ? ` ${JSON.stringify(i.props)}` : ''}${i.start?.where && i.start.where !== 'nowhere' ? ` (${i.start.where === 'step' ? `в ${i.start.step}` : 'в рюкзаке'})` : ''}`)),
    ...list('Активности', (q.activities || []).map(a => `${a.id} «${a.title || ''}» (${a.launch === 'block' ? 'кубиком' : 'сразу'})`)),
    ...list('Задания', (q.nodes || []).filter(n => n.type === 'task').map(n => `${n.id} «${n.title || ''}»${n.activity ? ` [${n.activity}]` : ''}`)),
    ...list('Переменные', vars),
    ...list('Панель игрока', (q.hud || []).map(x => `${x.id} «${x.title || ''}»`)),
    '',
    `## Блоки на экране (${stacks.length} ${plural(stacks.length, 'группа', 'группы', 'групп')}; сверху вниз, слева направо; отступ — вложенность)`,
  ];
  if (!stacks.length) out.push('— блоков нет');
  stacks.forEach((s, i) => {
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

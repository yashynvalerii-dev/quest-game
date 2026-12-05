// The debug tracker (owner «да» 2026-11-29): «▶ Играть» reports with findings and script errors met in the lab
// become GitHub Issues of this public repository; the scenario department analyses them. Pure — tested in
// tests/tracker.test.mjs; the I/O lives in scripts/debug-tracker.mjs (GitHub Actions only).

/** Free text may carry an address or coordinates typed by hand: keep the words, hide those (as the cloud reader). */
export function scrub(text) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi, '[почта]')
    .replace(/\+?\d[\d\s()-]{7,}\d/g, '[телефон]')
    .replace(/-?\d{1,3}[.,]\d{4,}/g, '[координаты]');
}

const KIND_LABEL = {build: 'сборка', run: 'выполнение', logic: 'логика'};
export const LABELS = Object.freeze({tracker: 'трекер', ...KIND_LABEL});

function hash(text) { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); }
export const markerOf = key => `<!-- qg-tracker:${key} -->`;

/**
 * labRuns documents (as read from Firestore) + markers already in issues → issues to open:
 * [{key, title, labels, body}]. One issue per «Играть» report with findings (key: quest + time), one per distinct
 * script error met in the lab (key: quest + message).
 */
export function issuesFor(docs, seen) {
  const out = [];
  const add = (key, title, labels, body) => { if (!seen.has(key) && !out.some(x => x.key === key)) out.push({key, title: scrub(title).slice(0, 200), labels, body: `${scrub(body)}\n\n${markerOf(key)}`}); };
  for (const d of docs) {
    const r = d.report || {};
    const quest = `«${d.title || d.questId}» (${d.questId})`;
    // every build kept in the report (the last 10 — a newer run must not hide an older one), each once
    for (const b of [r.build, ...(Array.isArray(r.builds) ? r.builds : [])]) {
    if (b && Array.isArray(b.findings) && b.findings.length) {
      const errors = b.findings.filter(f => f.level === 'error').length;
      const kinds = [...new Set(b.findings.map(f => f.kind))].map(k => KIND_LABEL[k]).filter(Boolean);
      add(`build:${d.questId}:${b.at}`, `Играть ${quest}: ошибок ${errors}, предупреждений ${b.findings.length - errors}`,
        [LABELS.tracker, ...kinds], `${b.markdown || b.findings.map(f => `- ${f.text}`).join('\n')}\n\nВерсия: ${b.version || '?'}`);
    }
    }
    for (const e of (r.journal || []).filter(j => j.kind === 'script-error')) {
      add(`run:${d.questId}:${hash(e.text)}`, `Лаборатория ${quest}: ${e.text}`.slice(0, 200), [LABELS.tracker, LABELS.run],
        `Ошибка сценария во время игры в лаборатории.\n\n- Квест: ${quest}\n- Игрок: ${e.who || '—'}, время ${e.t || '—'}\n- ${e.text}\n\nЖурнал вокруг ошибки:\n${(r.journal || []).slice(-15).map(j => `- ${j.t} ${j.who || ''} ${j.text}`).join('\n')}`);
    }
  }
  return out;
}

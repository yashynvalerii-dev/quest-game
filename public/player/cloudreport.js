// Cloud copy of the field report (owner 2026-12-15, D-089): the report a tester used to download and send by hand
// goes to the developer by itself, as in Radar Fox, STALKER GPS and Trip Group (dev-hub guides/FIREBASE_CLOUD_DATA.md).
// One playthrough = one document testReports/{id}, overwritten with the whole report each time («cloud save» snapshot:
// the phone keeps the full journal locally, so every upload carries everything — a lost upload loses nothing).
// When: every 2 minutes, when the game goes to the background, when the network comes back, at «Начать заново».
// Who: players who ticked the test agreement (its text says the report goes to the developer). Only a read-only reader
// sees the collection (firestore.rules); the reports land in the private repository quest-game-reports.
// Pure logic here (tests/cloud-report.test.mjs); play.js wires it to the page and public/cloud.js to Firestore.

export const CLOUD_REPORT = Object.freeze({
  everyMs: 120000,     // the guide: a flush every ~2 minutes
  retryMs: 30000,      // after an error
  md: 200000,          // characters (UTF-8 Cyrillic is 2 bytes: a document must stay under 1 MiB)
  kml: 300000,
});

/** A report id: a random UUID, once per playthrough (kept in the field journal). */
export const newReportId = (c = globalThis.crypto) => (c?.randomUUID ? c.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
export const REPORT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The document fields (without uid and updatedAt, which cloud.js adds). Too long a text is cut at the end with a note. */
export function reportDoc(field, {md = '', kml = '', name = '', version = '', layout = ''} = {}) {
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 80)}\n\n… (отчёт обрезан: длиннее ${n} знаков)\n` : s);
  return {
    code: String(field.code || '').slice(0, 12),
    questId: String(field.questId || '').slice(0, 40),
    title: String(field.title || '').slice(0, 120),
    name: String(name || '').slice(0, 60),
    version: String(version || field.version || '').slice(0, 80),
    startedAt: Number(field.startedAt) || 0,
    md: cut(String(md), CLOUD_REPORT.md),
    ...(kml && kml.length <= CLOUD_REPORT.kml ? {kml: String(kml)} : {}),
    // D-110: the world's layout for the studio (firestore.rules: a text ≤ 60 000)
    ...(layout && layout.length <= 60000 ? {layout: String(layout)} : {}),
  };
}

/**
 * The upload schedule: one upload at a time; `flush(force)` sends when due (or forced) and the player agreed;
 * an error waits retryMs. `status()` — for the diary line «☁ отправлен в 16:05».
 */
export function createUploader({put, build, allowed, online = () => true, now = Date.now, onError = null}) {
  let busy = null, last = -Infinity, lastOk = 0, failedAt = 0, error = ''; // the first flush goes at once
  async function flush(force = false) {
    if (busy) return busy;
    if (!allowed() || !online()) return false;
    const t = now();
    if (!force && t - last < CLOUD_REPORT.everyMs) return false;
    last = t;
    const run = (async () => {
      try {
        const doc = build();
        if (!doc) return false;
        await put(doc.id, doc.data);
        lastOk = now(); failedAt = 0; error = '';
        return true;
      } catch (e) {
        failedAt = now(); last = failedAt - CLOUD_REPORT.everyMs + CLOUD_REPORT.retryMs; // next try in retryMs
        const was = error;
        error = String(e?.code || e?.message || e).slice(0, 80);
        if (error !== was) onError?.(error); // the guide: every cloud error goes to the local diagnostics, once per kind
        return false;
      }
    })();
    busy = run;
    run.finally(() => { if (busy === run) busy = null; });
    return busy;
  }
  return {flush, status: () => ({sentAt: lastOk || null, error: error || null})};
}

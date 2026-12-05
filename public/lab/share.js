// The scenarist's read-only link to the lab reports (owner 2026-12-05): Firestore documents shared/<token> (the list
// of quests) and shared/<token>--<quest id> (the report as Markdown), readable by anyone who knows the token, never
// listed, written only by the organizer (firestore.rules). The token is a random 24 characters kept in the organizer's
// browser. Pure; tests/lab-report.test.mjs.
export const SHARE_RE = /^[A-Za-z0-9]{24}$/;
const PROJECT = 'quest-game-city';

export function newShareToken(rnd = n => crypto.getRandomValues(new Uint8Array(n))) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return [...rnd(24)].map(b => abc[b % abc.length]).join('');
}
export const shareDocId = (token, questId) => (questId ? `${token}--${questId}` : token);
/** The REST address the scenarist opens: plain JSON, the report in fields.text.stringValue. */
export const shareUrl = (token, questId) => `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/shared/${shareDocId(token, questId)}`;

/** The list document: newest first, at most 50 quests. */
export function withShared(list, entry) {
  return [entry, ...(Array.isArray(list) ? list : []).filter(x => x.questId !== entry.questId)].slice(0, 50);
}

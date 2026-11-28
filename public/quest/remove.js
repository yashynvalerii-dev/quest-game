// Deleting a quest (owner 2026-11-28): a plain confirmation with the title; a switched-on quest cannot be deleted
// (switch it off first); its lab report goes with it; no recycle bin (a quest comes back by importing it again).
import {t} from '../i18n.js';

export const canDelete = quest => Boolean(quest) && quest.status !== 'active';

/** Asks, deletes, says why not. → true when deleted. */
export async function removeQuest(cloud, quest, {ask = msg => confirm(msg), tell = msg => alert(msg)} = {}) {
  if (!canDelete(quest)) { tell(t('del.active')); return false; }
  if (!ask(t('del.confirm', quest.title || quest.id))) return false;
  try {
    await cloud.deleteQuest(quest.id);
    return true;
  } catch (error) {
    tell(t('del.error', error?.code || error?.message || 'unknown'));
    return false;
  }
}

// Skins of the player's screen (owner 2026-12-22, D-101): «Базовый» and «Пустошь» (post-apocalypse). The scenarist picks
// one in the quest settings (quest.settings.skin); the screen sets data-skin on the phone frame and style.css does the rest.
// A skin changes only the look, never the game. More skins (and own icons instead of emoji) are the plan's later step.
export const SKINS = Object.freeze(['base', 'wasteland']);

/** The skin of a quest: a known one or «Базовый». */
export function skinOf(quest) {
  const s = quest?.settings?.skin;
  return SKINS.includes(s) ? s : 'base';
}

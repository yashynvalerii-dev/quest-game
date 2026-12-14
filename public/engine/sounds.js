// Interface sounds (owner 2026-12-06: «эффекты нажатия, щелчки и прочие мелочи без голоса и музыки»): Kenney Interface
// Sounds, CC0 (public/assets/sounds/LICENSE.txt), mp3 64 kbit/s mono. The engine only names them; the phone plays them.
export const SOUNDS = Object.freeze(['back_001', 'back_002', 'back_003', 'back_004', 'bong_001', 'click_001', 'click_002', 'click_003', 'click_004', 'click_005', 'close_001', 'close_002', 'close_003', 'close_004', 'confirmation_001', 'confirmation_002', 'confirmation_003', 'confirmation_004', 'drop_001', 'drop_002', 'drop_003', 'drop_004', 'error_001', 'error_002', 'error_003', 'error_004', 'error_005', 'error_006', 'error_007', 'error_008', 'glass_001', 'glass_002', 'glass_003', 'glass_004', 'glass_005', 'glass_006', 'glitch_001', 'glitch_002', 'glitch_003', 'glitch_004', 'maximize_001', 'maximize_002', 'maximize_003', 'maximize_004', 'maximize_005', 'maximize_006', 'maximize_007', 'maximize_008', 'maximize_009', 'minimize_001', 'minimize_002', 'minimize_003', 'minimize_004', 'minimize_005', 'minimize_006', 'minimize_007', 'minimize_008', 'minimize_009', 'open_001', 'open_002', 'open_003', 'open_004', 'pluck_001', 'pluck_002', 'question_001', 'question_002', 'question_003', 'question_004', 'scratch_001', 'scratch_002', 'scratch_003', 'scratch_004', 'scratch_005', 'scroll_001', 'scroll_002', 'scroll_003', 'scroll_004', 'scroll_005', 'select_001', 'select_002', 'select_003', 'select_004', 'select_005', 'select_006', 'select_007', 'select_008', 'switch_001', 'switch_002', 'switch_003', 'switch_004', 'switch_005', 'switch_006', 'switch_007', 'tick_001', 'tick_002', 'tick_004', 'toggle_001', 'toggle_002', 'toggle_003', 'toggle_004']);
/** The phone's own feedback, as in games: every press, a thing got / lost, a message, a question, a refusal. */
/** The detector's beep (navigation «детектор»). */
export const DETECTOR_SOUND = 'tick_002';
export const UI_SOUNDS = Object.freeze({ping: 'glass_002', press: 'select_001', got: 'confirmation_001', lost: 'drop_002', popup: 'bong_001', ask: 'question_001', refused: 'error_004'});

/** D-079: the sound of a sensor in hand (the scenarist picks it in the thing's card) — a click, a beep or silence. */
export const SENSOR_SOUND_FILES = Object.freeze({click: 'tick_002', beep: 'glass_001'});
/** How often it clicks at a reading 0…100: none at 0, every 2 s when barely felt, 6–7 a second at the source. */
export function sensorClickMs(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(2000 - Math.min(100, value) / 100 * 1850);
}

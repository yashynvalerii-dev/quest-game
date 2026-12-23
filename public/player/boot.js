// D-103 (owner 2026-12-23): the device switches on. When the quest names the player's device («ПДА · Сеть Зоны»), entering
// the game shows its start screen for a moment — the boot screen of devices in games (S.T.A.L.K.E.R.'s PDA, Fallout's
// Pip-Boy). Over the screen, a tap skips it; it never blocks the game (the screen under it is already live).
import {t} from '../i18n.js';

export const BOOT_MS = 1800;

/** The lines the start screen types out (pure, for tests). */
export function bootLines(device, {online = true} = {}) {
  return [`📟 ${device}`, t('play.boot.power'), t('play.boot.link'), online ? t('play.boot.ok') : t('play.boot.offline')];
}

export function bootSplash(frame, device, {online = true, ms = BOOT_MS} = {}) {
  if (!frame || !device) return null;
  frame.querySelector(':scope > .ph-boot')?.remove();
  const box = document.createElement('div');
  box.className = 'ph-boot';
  box.setAttribute('role', 'status');
  const lines = bootLines(device, {online});
  lines.forEach((line, i) => {
    const p = document.createElement(i ? 'p' : 'b');
    p.textContent = line;
    p.style.animationDelay = `${Math.round(i * ms / (lines.length + 1))}ms`;
    box.append(p);
  });
  const close = () => { box.classList.add('is-gone'); setTimeout(() => box.remove(), 300); };
  box.addEventListener('click', close);
  frame.append(box);
  setTimeout(close, ms);
  return box;
}

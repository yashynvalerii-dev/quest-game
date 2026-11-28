// Minimal i18n: t('key', arg0, arg1…) with {0}, {1}… placeholders.
// G1 ships Russian only; other languages are added as new locale files (owner decision 2026-11-01).
import ru from './locales/ru.js';

const LOCALES = Object.freeze({ru});
let current = 'ru';

export function setLocale(code) {
  if (!LOCALES[code]) throw new Error(`Unknown locale: ${code}`);
  current = code;
}

export function locale() {
  return current;
}

export function hasKey(key, code = current) {
  return Object.prototype.hasOwnProperty.call(LOCALES[code], key);
}

// Placeholders: positional {0} {1}… from the arguments, or named {name} when one plain object is passed.
export function t(key, ...args) {
  const text = hasKey(key) ? LOCALES[current][key] : key;
  const named = args.length === 1 && args[0] !== null && typeof args[0] === 'object' ? args[0] : null;
  return text.replace(/\{(\w+)\}/g, (match, name) => {
    const value = named ? named[name] : args[name];
    return value !== undefined ? String(value) : match;
  });
}

// Text of a validator issue (public/quest/format.js) in the current language.
export function issueText(issue) {
  return t(`issue.${issue.code}`, issue.params ?? {});
}

// Fills every element marked data-i18n="key" (optional data-i18n-args="a|b").
export function translateDom(root) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const args = el.dataset.i18nArgs ? el.dataset.i18nArgs.split('|') : [];
    el.textContent = t(el.dataset.i18n, ...args);
  }
}

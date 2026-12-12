import { en, type MessageKey, type Messages } from './en';
import { pl } from './pl';

export type Locale = 'en' | 'pl';

export const LOCALES: readonly { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'pl', label: 'Polski' },
];

const dictionaries: Record<Locale, Messages> = { en, pl };

const STORAGE_KEY = 'pixio.locale';

let current: Locale = 'en';
const listeners = new Set<(locale: Locale) => void>();

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'pl';
}

/**
 * Picks the initial locale: a stored choice wins, then the first supported
 * browser language, then English.
 */
export function resolveLocale(stored: string | null, browserLanguages: readonly string[]): Locale {
  if (isLocale(stored)) return stored;
  for (const lang of browserLanguages) {
    const base = lang.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}

export function initLocale(): Locale {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable (privacy mode); fall back to browser languages.
  }
  current = resolveLocale(stored, navigator.languages ?? [navigator.language]);
  document.documentElement.lang = current;
  return current;
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Ignore: the choice just won't persist.
  }
  document.documentElement.lang = locale;
  for (const listener of listeners) listener(locale);
}

export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type MessageParams = Readonly<Record<string, string | number>>;

/** Translates `key` in `locale`, replacing `{name}` placeholders with `params`. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const message = dictionaries[locale][key];
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Translates `key` in the current locale. */
export function t(key: MessageKey, params?: MessageParams): string {
  return translate(current, key, params);
}

export type { MessageKey };

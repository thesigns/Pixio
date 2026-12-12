import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { pl } from '../src/i18n/pl';
import { resolveLocale, t } from '../src/i18n';

describe('resolveLocale', () => {
  it('prefers a stored valid locale', () => {
    expect(resolveLocale('pl', ['en-US'])).toBe('pl');
  });

  it('ignores an invalid stored value', () => {
    expect(resolveLocale('de', ['pl-PL'])).toBe('pl');
  });

  it('uses the first supported browser language', () => {
    expect(resolveLocale(null, ['de-DE', 'pl', 'en'])).toBe('pl');
  });

  it('falls back to English', () => {
    expect(resolveLocale(null, ['de-DE', 'fr'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
  });
});

describe('dictionaries', () => {
  it('Polish defines exactly the English keys', () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
  });

  it('has no empty strings', () => {
    for (const dict of [en, pl]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value, key).not.toBe('');
      }
    }
  });

  it('translates by key and locale', () => {
    expect(t('menu.file', 'en')).toBe('File');
    expect(t('menu.file', 'pl')).toBe('Plik');
  });
});

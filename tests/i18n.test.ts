import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { pl } from '../src/i18n/pl';
import { resolveLocale, translate } from '../src/i18n';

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

  it('uses the same {parameters} in both languages', () => {
    const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(params(pl[key]), key).toEqual(params(en[key]));
    }
  });

  it('has no empty strings', () => {
    for (const dict of [en, pl]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value, key).not.toBe('');
      }
    }
  });

  it('translates by key and locale', () => {
    expect(translate('en', 'menu.file')).toBe('File');
    expect(translate('pl', 'menu.file')).toBe('Plik');
  });

  it('interpolates parameters and keeps unknown placeholders', () => {
    expect(translate('en', 'toast.saved', { name: 'a.pixio' })).toBe('Saved a.pixio');
    expect(translate('en', 'toast.saved')).toBe('Saved {name}');
  });

  it('uses the same placeholders in every language', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(pl[key]), key).toEqual(placeholders(en[key]));
    }
  });
});

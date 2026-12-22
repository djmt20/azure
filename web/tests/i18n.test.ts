import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTranslation, preferredLanguage } from '../src/i18n';
import { frenchApiError, frenchApiErrors, frenchApiPatterns } from '../src/i18n/apiErrors';
import { en } from '../src/i18n/en';
import { fr } from '../src/i18n/fr';
import { regionOptions } from '../src/regions';

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('language choice', () => {
  it.each([
    [['fr-CA', 'en-CA'], 'fr'], [['en-US', 'fr'], 'en'], [['es', 'FR'], 'fr'], [['de'], 'en'], [[], 'en'],
  ])('picks from %j', (browser, expected) => {
    expect(preferredLanguage(browser)).toBe(expected);
  });
});

describe('phrases', () => {
  // The compiler checks that nothing is missing; this checks that nothing was left in English or empty.
  const sameInBoth = new Set(['Description', 'Date', 'Total', 'Catalogue', 'Actions', 'Canada', 'intention']);
  const walk = (a: object, b: object, path = ''): string[] => Object.entries(a).flatMap(([key, english]) => {
    const french = (b as Record<string, unknown>)[key];
    if (typeof english === 'object') return walk(english, french as object, `${path}${key}.`);
    if (typeof english === 'function') {
      const args = Array.from({ length: english.length }, (_, index) => (/count/i.test(english.toString().split('=>')[0]) ? index + 2 : `<${index}>`));
      const text = (french as (...values: unknown[]) => string)(...args);
      const lost = args.filter((value) => !text.includes(String(value)));
      return text === english(...args) || lost.length > 0 ? [`${path}${key}: ${text}`] : [];
    }
    return !french || (french === english && !sameInBoth.has(english) && english !== 'active') ? [`${path}${key}`] : [];
  });
  it('are all translated, with every name and amount kept', () => {
    expect(walk(en, fr)).toEqual([]);
  });

  it('uses the right plurals', () => {
    expect([0, 1, 2].map(en.cart.count)).toEqual(['0 pieces', '1 piece', '2 pieces']);
    expect([0, 1, 2].map(fr.cart.count)).toEqual(['0 article', '1 article', '2 articles']);
  });
});

describe('formats', () => {
  const english = createTranslation('en', ['en-CA']);
  const french = createTranslation('fr', ['en-CA']);
  it('names the dollars whatever region the browser is set to', () => {
    for (const region of ['en-US', 'en-CA', 'en-GB', 'en-AU']) {
      expect(createTranslation('en', [region]).money(20, 'usd')).toBe('US$20.00');
      expect(createTranslation('en', [region]).money(20, 'cad')).toBe('CA$20.00');
    }
    for (const region of ['fr-CA', 'fr-FR', 'fr-BE']) {
      expect(plain(createTranslation('fr', [region]).money(20, 'usd'))).toBe('20,00 $ US');
      expect(plain(createTranslation('fr', [region]).money(20, 'cad'))).toBe('20,00 $ CA');
    }
  });
  it('writes prices the way each language does', () => {
    expect(english.money(1234.5, 'usd')).toBe('US$1,234.50');
    expect(plain(french.money(1234.5, 'usd'))).toBe('1 234,50 $ US');
    expect(english.wholeMoney(6, 'usd')).toBe('US$6');
    expect(plain(french.wholeMoney(6, 'cad'))).toBe('6 $ CA');
    expect(english.wholeMoney(50, 'cad')).toBe('CA$50');
  });
  it('writes dates in each language', () => {
    expect(french.date('2026-08-21T12:00:00Z')).toContain('août');
    expect(english.date('2026-08-21T12:00:00Z')).toContain('Aug');
  });
  it('lists regions alphabetically with their usual codes', () => {
    const provinces = regionOptions('CA', 'fr');
    expect(provinces).toHaveLength(13);
    expect(provinces).toContainEqual(['QC', 'Québec']);
    expect(provinces.map(([code]) => code).indexOf('PE')).toBeLessThan(provinces.map(([code]) => code).indexOf('MB'));
    expect(regionOptions('US', 'fr').map(([code]) => code).sort()).toEqual(regionOptions('US', 'en').map(([code]) => code).sort());
  });
});

describe('API errors', () => {
  const french = createTranslation('fr');
  it('translates known messages and keeps their details', () => {
    expect(frenchApiError('Mug has only 1 units available')).toBe('Il ne reste que 1 unité de Mug.');
    expect(frenchApiError('Atelier is not yet ready to receive payments. Remove their items to continue.')).toContain('Atelier ne peut pas');
  });
  it('never shows an untranslated message in French', () => {
    expect(french.errorText(new Error('Something new'), 'Impossible.')).toBe('Impossible.');
    expect(french.errorText(new Error('toString'), 'Impossible.')).toBe('Impossible.');
    expect(createTranslation('en').errorText(new Error('Something new'), 'Failed.')).toBe('Something new');
  });
  it('matches what the API really sends', () => {
    const folder = new URL('../../api/src', import.meta.url).pathname;
    const source = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts')).map((file) => readFileSync(join(folder, file), 'utf8')).join('\n');
    const sent = [...Object.keys(frenchApiErrors), ...frenchApiPatterns.map(({ fixedText }) => fixedText)];
    expect(sent.filter((message) => !source.includes(message))).toEqual([]);
  });
});

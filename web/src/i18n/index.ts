import type { Currency } from '../api/types';
import type { Language } from '@marketplace/shared';
import { useSyncExternalStore } from 'react';
import { frenchApiError } from './apiErrors';
import { en, type Messages } from './en';
import { fr } from './fr';

export type { Language, Messages };

const STORAGE_KEY = 'hh-language';
const messages: Record<Language, Messages> = { en, fr };

const isLanguage = (value: unknown): value is Language => value === 'en' || value === 'fr';

/** The first language the browser asks for that the site has, or English. */
export function preferredLanguage(browserLanguages: readonly string[]): Language {
  return browserLanguages.map((tag) => tag.slice(0, 2).toLowerCase()).find(isLanguage) ?? 'en';
}

/** French pages have their own addresses, so that search engines can list both languages. */
const isFrenchPath = (path: string) => /^\/fr(\/|$)/.test(path);

/** Where to find the same page in the other language, or nothing when both share an address. */
export function pathInLanguage(path: string, language: Language): string | undefined {
  if (language === 'en') return isFrenchPath(path) ? path.slice(3) || '/' : undefined;
  if (path === '/') return '/fr';
  return /^\/products(\/|$)/.test(path) ? `/fr${path}` : undefined;
}

function startingLanguage(): Language {
  if (isFrenchPath(window.location.pathname)) {
    rememberLanguage('fr');
    return 'fr';
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    // Storage can be blocked; the browser's language still works.
  }
  return preferredLanguage(navigator.languages);
}

export function createTranslation(language: Language, browserLanguages: readonly string[] = []) {
  // Keep a regional choice such as en-GB when it matches, so that dates look familiar.
  const locale = browserLanguages.find((tag) => tag.toLowerCase().startsWith(`${language}-`)) ?? `${language}-CA`;
  const formats = new Map<string, Intl.NumberFormat>();
  const price = (currency: Currency, digits?: number) => {
    const key = `${currency}:${digits}`;
    if (!formats.has(key)) {
      formats.set(key, new Intl.NumberFormat(locale, {
        style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits,
      }));
    }
    return formats.get(key)!;
  };
  // Browsers name a currency differently from one region to the next, and often just write $.
  // Shoppers need to see which dollars a price is in: US$12.00 or CA$12.00, 12,00 $ US or 12,00 $ CA.
  const country = { usd: 'US', cad: 'CA' } as const;
  const named = (amount: string, currency: Currency) => (language === 'fr' ? `${amount}\u00a0${country[currency]}` : `${country[currency]}${amount}`);
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const t = messages[language];
  return {
    language,
    t,
    money: (amount: number, currency: Currency) => named(price(currency).format(amount), currency),
    wholeMoney: (amount: number, currency: Currency) => named(price(currency, 0).format(amount), currency),
    date: (value: string) => dates.format(new Date(value)),
    /** What to tell the reader about a failure; `fallback` says which action failed. */
    errorText: (reason: unknown, fallback: string): string => {
      if (!(reason instanceof Error)) return fallback;
      return language === 'en' ? reason.message : frenchApiError(reason.message) ?? fallback;
    },
  };
}

function rememberLanguage(language: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The choice still applies until the page is closed.
  }
}

/** Names the page in the browser tab; without a product, as the site itself. */
export function describePage(product?: { name: string; description: string }): void {
  const { language, t } = getCurrent();
  document.documentElement.lang = language;
  document.title = product ? `${product.name} — Hearth & Hand` : t.siteTitle;
  document.querySelector('meta[name="description"]')?.setAttribute('content', product?.description || t.siteDescription);
}

let current: ReturnType<typeof createTranslation> | undefined;
const listeners = new Set<() => void>();

function getCurrent() {
  if (!current) {
    current = createTranslation(startingLanguage(), navigator.languages);
    document.documentElement.lang = current.language;
    // Product pages arrive with their own title, which the site's would replace until the product loads.
    if (!window.location.pathname.includes('/products')) describePage();
  }
  return current;
}

export function setLanguage(language: Language): void {
  rememberLanguage(language);
  current = createTranslation(language, navigator.languages);
  describePage();
  listeners.forEach((listener) => listener());
}

export function useI18n() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getCurrent,
  );
}

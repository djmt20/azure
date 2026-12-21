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

function startingLanguage(): Language {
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
  const price = (digits?: number) => new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  // Browsers name the currency differently from one region to the next, and often just write $.
  // Shoppers in Canada need to see that these are US dollars.
  const inUsDollars = (amount: string) => (language === 'fr' ? `${amount}\u00a0US` : `US${amount}`);
  const exact = price();
  const whole = price(0);
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const t = messages[language];
  return {
    language,
    t,
    money: (amount: number) => inUsDollars(exact.format(amount)),
    wholeMoney: (amount: number) => inUsDollars(whole.format(amount)),
    date: (value: string) => dates.format(new Date(value)),
    /** What to tell the reader about a failure; `fallback` says which action failed. */
    errorText: (reason: unknown, fallback: string): string => {
      if (!(reason instanceof Error)) return fallback;
      return language === 'en' ? reason.message : frenchApiError(reason.message) ?? fallback;
    },
  };
}

function describePage({ language, t }: ReturnType<typeof createTranslation>): void {
  document.documentElement.lang = language;
  document.title = t.siteTitle;
  document.querySelector('meta[name="description"]')?.setAttribute('content', t.siteDescription);
}

let current: ReturnType<typeof createTranslation> | undefined;
const listeners = new Set<() => void>();

function getCurrent() {
  if (!current) {
    current = createTranslation(startingLanguage(), navigator.languages);
    describePage(current);
  }
  return current;
}

export function setLanguage(language: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The choice still applies until the page is closed.
  }
  current = createTranslation(language, navigator.languages);
  describePage(current);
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

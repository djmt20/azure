/** The currencies a seller can price in. Stripe takes them in lower case. */
export const CURRENCIES = ['usd', 'cad'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Written before the amount in English (US$12.00) and after it in French (12,00 $ US). */
export const CURRENCY_COUNTRY: Record<Currency, string> = { usd: 'US', cad: 'CA' };

/** Such as US$12.00 or 12,00 $ CA. Shoppers in Canada need to see which dollars a price is in. */
export function formatMoney(amount: number, currency: Currency, language: 'en' | 'fr'): string {
  const country = CURRENCY_COUNTRY[currency];
  if (language === 'fr') {
    const number = new Intl.NumberFormat('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
    return `${number}\u00a0$\u00a0${country}`;
  }
  return `${country}$${amount.toFixed(2)}`;
}

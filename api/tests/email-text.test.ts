import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emailWording, frenchPayoutReasons } from '../src/services/emailText.js';

const order = { id: '4743f592-0a7f-45ab-af65-c8ad43a7aaa0', items: 'Bowl × 2', total: 1240, currency: 'usd' as const, link: 'https://shop.test/orders' };
const stuck = { orderId: order.id, placed: '2026-12-20', seller: 'Maker', owed: 24, currency: 'usd' as const, reason: 'Seller has no Stripe account' };
const emails = (language: 'en' | 'fr') => {
  const wording = emailWording[language];
  return [
    wording.refundRequested(order, 'Maker'),
    wording.refundApproved(order, { amount: 51.98, payoutTakenBack: true, cancelled: true }),
    wording.refundDeclined(order),
    wording.stuckPayouts([stuck], order.link),
    wording.stuckPayouts([stuck, stuck], order.link),
  ];
};
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('emails', () => {
  it.each(['en', 'fr'] as const)('name the order, link to it and say US dollars in %s', (language) => {
    for (const { subject, text } of emails(language)) {
      expect(subject).not.toContain('undefined');
      expect(text).not.toContain('undefined');
      expect(text).toContain(order.id);
      expect(text).toContain(order.link);
      // Every amount says which dollars it is in.
      expect(plain(text).replace(/US\$\d|\d \$ US/g, '')).not.toContain('$');
    }
  });

  it('writes amounts the way each language does', () => {
    expect(emails('en')[1].text).toContain('US$51.98');
    expect(plain(emails('fr')[1].text)).toContain('51,98 $ US');
    expect(plain(emails('fr')[0].text)).toContain('1 240,00 $ US');
  });

  it('writes an order in Canadian dollars in them, refund and payout included', () => {
    const cad = { ...order, currency: 'cad' as const };
    const en = emailWording.en.refundApproved(cad, { amount: 51.98, payoutTakenBack: false, cancelled: false }).text;
    expect(en).toContain('CA$51.98');
    expect(en).toContain('Price: CA$1240.00');
    expect(en).not.toContain('US$');
    expect(plain(emailWording.fr.refundApproved(cad, { amount: 51.98, payoutTakenBack: false, cancelled: false }).text)).toContain('51,98 $ CA');
    expect(emailWording.en.stuckPayouts([{ ...stuck, currency: 'cad' }], order.link).text).toContain('Owed: CA$24.00');
  });

  it('are different in every line that is not data', () => {
    const [en, fr] = [emails('en'), emails('fr')];
    en.forEach(({ text }, index) => {
      const shared = text.split('\n').filter((line) => line && fr[index].text.split('\n').includes(line));
      expect(shared.filter((line) => line !== order.link)).toEqual([]);
    });
  });

  it('translates payout reasons the app really gives', () => {
    const folder = new URL('../src/services/', import.meta.url);
    const source = readdirSync(folder).filter((file) => file !== 'emailText.ts').map((file) => readFileSync(new URL(file, folder), 'utf8')).join('\n');
    for (const reason of Object.keys(frenchPayoutReasons)) expect(source).toContain(`'${reason}'`);
  });
});
